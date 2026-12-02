const express = require("express");
const multer = require("multer");
const { z } = require("zod");
const { pool } = require("../../db/pool");
const env = require("../../config/env");
const storage = require("../../lib/storage");
const { validate, numericParam } = require("../../lib/validate");
const { audit } = require("../../lib/audit");
const { AppError, badRequest, notFound } = require("../../lib/errors");
const { isConfigured } = require("../../lib/gemini");
const { aiLimiter } = require("../../middleware/rateLimit");
const { uploadGate } = require("../../lib/concurrency");
const { sanitizeLetterHtml, fieldKeysIn, FIELD_KEY } = require("./letterHtml");
const { importLetter, detectInHtml, SOURCES, TYPES } = require("./detect");
const { isValidFormula, referencedKeys } = require("./formulas");

const router = express.Router({ mergeParams: true });
router.param("templateId", numericParam);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 3, fields: 10 } });
const receive = (spec) => (req, res, next) =>
  upload.fields(spec)(req, res, (err) => {
    if (err?.code === "LIMIT_FILE_SIZE") return next(new AppError(413, "TOO_LARGE", `Files can be up to ${env.MAX_UPLOAD_MB} MB.`));
    if (err) return next(badRequest("The upload didn't come through. Try again."));
    next();
  });

const isPdf = (b) => b.subarray(0, 5).toString("latin1") === "%PDF-";
const isZip = (b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
function imageExt(b) {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ".png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ".jpg";
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return ".webp";
  return null;
}

async function saveImage(file, companyId, label) {
  if (!file) return undefined;
  const ext = imageExt(file.buffer);
  if (!ext) throw new AppError(415, "UNSUPPORTED_FILE", `The ${label} must be a PNG, JPG or WebP image.`);
  return storage.put(file.buffer, { companyId, ext });
}

const fieldSchema = z.object({
  key: z.string().regex(FIELD_KEY, "Field keys use lower-case letters, numbers and _."),
  label: z.string().trim().min(1).max(80),
  type: z.enum(TYPES).default("text"),
  source: z.enum(Object.keys(SOURCES)).default("manual"),
  // Calculated from other fields, e.g. basic_salary*12 or words(monthly_salary).
  formula: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || undefined)
    .refine((v) => v === undefined || isValidFormula(v), "Use field*12, field+field or words(field)."),
});
const fieldsSchema = z
  .array(fieldSchema)
  .max(80)
  .refine((fs) => new Set(fs.map((f) => f.key)).size === fs.length, "Two fields have the same key.")
  .refine((fs) => fs.every((f) => !f.formula || referencedKeys(f.formula).every((k) => k !== f.key && fs.some((o) => o.key === k))), "A calculated field refers to a field that doesn't exist.");

function shape(t) {
  return {
    ...t,
    fields: typeof t.fields === "string" ? JSON.parse(t.fields) : t.fields,
    has_header: Boolean(t.header_image_key),
    has_footer: Boolean(t.footer_image_key),
    header_image_key: undefined,
    footer_image_key: undefined,
  };
}

async function findTemplate(companyId, id) {
  const [[t]] = await pool.query("SELECT * FROM offer_letter_templates WHERE id = ? AND company_id = ?", [id, companyId]);
  if (!t) throw notFound("Template");
  return t;
}

/** Fields that exist in the body keep their settings; any placeholder without a field gets a default one. */
function reconcileFields(html, fields) {
  const keys = fieldKeysIn(html);
  const byKey = new Map(fields.map((f) => [f.key, f]));
  return keys.map((k) => byKey.get(k) ?? { key: k, label: k.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()), type: "text", source: "manual" });
}

router.get("/meta", (_req, res) => {
  res.json({ data: { sources: SOURCES, types: TYPES, ai_enabled: isConfigured() } });
});

router.get("/", validate(z.object({ status: z.enum(["active", "archived", "all"]).default("active") }), "query"), async (req, res) => {
  const { status } = req.valid.query;
  const [rows] = await pool.query(
    `SELECT t.id, t.name, t.description, t.fields, t.source_kind, t.detected_by, t.status, t.updated_at,
            t.header_image_key IS NOT NULL AS has_header, u.name AS updated_by_name,
            (SELECT COUNT(*) FROM offer_letters l WHERE l.template_id = t.id) AS letter_count
     FROM offer_letter_templates t LEFT JOIN users u ON u.id = t.updated_by
     WHERE t.company_id = ? ${status === "all" ? "" : "AND t.status = ?"}
     ORDER BY t.name LIMIT 200`,
    status === "all" ? [req.params.companyId] : [req.params.companyId, status]
  );
  res.json({ data: rows.map((r) => ({ ...r, fields: typeof r.fields === "string" ? JSON.parse(r.fields) : r.fields, has_header: Boolean(r.has_header) })) });
});

/** Upload a real offer letter (Word or PDF) and optional letterhead images; get a template back. */
router.post(
  "/import",
  aiLimiter,
  uploadGate,
  receive([
    { name: "file", maxCount: 1 },
    { name: "header", maxCount: 1 },
    { name: "footer", maxCount: 1 },
  ]),
  validate(z.object({ name: z.string().trim().min(1, "Name this template, e.g. Sales Executive offer.").max(160), description: z.string().trim().max(255).optional() })),
  async (req, res) => {
    const companyId = Number(req.params.companyId);
    const file = req.files?.file?.[0];
    if (!file) throw badRequest("Choose the offer letter file.", { fields: { file: "Choose the offer letter file." } });

    let kind;
    if (isPdf(file.buffer)) kind = "pdf";
    else if (isZip(file.buffer) && /\.docx$/i.test(file.originalname)) kind = "docx";
    else throw new AppError(415, "UNSUPPORTED_FILE", "Upload the letter as a Word (.docx) or PDF file. Old .doc files need saving as .docx first.");

    let header_image_key = await saveImage(req.files?.header?.[0], companyId, "letterhead");
    let footer_image_key = await saveImage(req.files?.footer?.[0], companyId, "footer");

    let result;
    try {
      result = await importLetter(file.buffer, kind);
    } catch (err) {
      req.log?.warn({ err }, "letter import failed");
      throw badRequest("This file couldn't be read. Make sure it isn't password-protected, or try the other format.");
    }

    // A PDF brings its own letterhead (cut from the pages) unless images were uploaded.
    if (!header_image_key && result.header) header_image_key = await storage.put(result.header.png, { companyId, ext: ".png" });
    if (!footer_image_key && result.footer) footer_image_key = await storage.put(result.footer.png, { companyId, ext: ".png" });

    const fields = reconcileFields(result.html, result.fields);
    const [r] = await pool.query("INSERT INTO offer_letter_templates SET ?", [
      {
        company_id: companyId,
        name: req.valid.body.name,
        description: req.valid.body.description || null,
        body_html: result.html,
        fields: JSON.stringify(fields),
        header_image_key: header_image_key ?? null,
        footer_image_key: footer_image_key ?? null,
        ...(result.header && !req.files?.header ? { header_height_mm: Math.min(80, Math.max(10, Math.round(result.header.mm))) } : {}),
        ...(result.footer && !req.files?.footer ? { footer_height_mm: Math.min(60, Math.max(5, Math.round(result.footer.mm))) } : {}),
        ...(result.marginMm ? { margin_mm: Math.min(40, Math.max(8, result.marginMm)) } : {}),
        ...(result.fontPt ? { font_size_pt: Math.min(16, Math.max(8, result.fontPt)) } : {}),
        source_file_name: file.originalname.slice(0, 255),
        source_kind: kind,
        detected_by: result.detectedBy,
        created_by: req.user.id,
        updated_by: req.user.id,
      },
    ]);
    await audit(req, { action: "import", entityType: "offer_template", entityId: r.insertId, companyId, summary: req.valid.body.name });
    res.status(201).json({
      data: shape(await findTemplate(companyId, r.insertId)),
      meta: { detected_by: result.detectedBy, notice: result.notice, found: fields.length, letterhead_from_file: Boolean(result.header || result.footer) },
    });
  }
);

router.post("/", validate(z.object({ name: z.string().trim().min(1).max(160) })), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const [r] = await pool.query("INSERT INTO offer_letter_templates SET ?", [
    { company_id: companyId, name: req.valid.body.name, body_html: "<p></p>", fields: "[]", created_by: req.user.id, updated_by: req.user.id },
  ]);
  res.status(201).json({ data: shape(await findTemplate(companyId, r.insertId)) });
});

router.get("/:templateId", async (req, res) => {
  res.json({ data: shape(await findTemplate(Number(req.params.companyId), req.params.templateId)) });
});

const updateSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(255).nullish(),
  body_html: z.string().max(5_000_000, "The letter is too large.").optional(),
  fields: fieldsSchema.optional(),
  header_height_mm: z.coerce.number().int().min(10).max(80).optional(),
  footer_height_mm: z.coerce.number().int().min(5).max(60).optional(),
  margin_mm: z.coerce.number().min(8).max(40).optional(),
  font_size_pt: z.coerce.number().min(8).max(16).optional(),
});

router.patch("/:templateId", validate(updateSchema), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const before = shape(await findTemplate(companyId, req.params.templateId));
  const body = { ...req.valid.body };
  if (body.body_html !== undefined) body.body_html = sanitizeLetterHtml(body.body_html);
  const html = body.body_html ?? (await findTemplate(companyId, before.id)).body_html;
  body.fields = JSON.stringify(reconcileFields(html, body.fields ?? before.fields));
  await pool.query("UPDATE offer_letter_templates SET ?, updated_by = ? WHERE id = ?", [body, req.user.id, before.id]);
  await audit(req, { action: "update", entityType: "offer_template", entityId: before.id, companyId, summary: body.name ?? before.name });
  res.json({ data: shape(await findTemplate(companyId, before.id)) });
});

router.post("/:templateId/detect", aiLimiter, async (req, res) => {
  const companyId = Number(req.params.companyId);
  const t = shape(await findTemplate(companyId, req.params.templateId));
  const raw = await findTemplate(companyId, t.id);
  const result = await detectInHtml(raw.body_html, t.fields);
  res.json({ data: { body_html: result.html, fields: reconcileFields(result.html, result.fields) }, meta: { added: result.added, detected_by: result.detectedBy } });
});

router.post(
  "/:templateId/letterhead",
  uploadGate,
  receive([
    { name: "header", maxCount: 1 },
    { name: "footer", maxCount: 1 },
  ]),
  async (req, res) => {
    const companyId = Number(req.params.companyId);
    const t = await findTemplate(companyId, req.params.templateId);
    // Old images are kept: letters already made still point at them.
    const header = await saveImage(req.files?.header?.[0], companyId, "letterhead");
    const footer = await saveImage(req.files?.footer?.[0], companyId, "footer");
    const changes = {};
    if (header) changes.header_image_key = header;
    if (footer) changes.footer_image_key = footer;
    if (!Object.keys(changes).length) throw badRequest("Choose an image to upload.");
    await pool.query("UPDATE offer_letter_templates SET ?, updated_by = ? WHERE id = ?", [changes, req.user.id, t.id]);
    res.json({ data: shape(await findTemplate(companyId, t.id)) });
  }
);

router.delete("/:templateId/letterhead/:which", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const t = await findTemplate(companyId, req.params.templateId);
  const col = { header: "header_image_key", footer: "footer_image_key" }[req.params.which];
  if (!col) throw notFound("Letterhead part");
  await pool.query(`UPDATE offer_letter_templates SET ${col} = NULL, updated_by = ? WHERE id = ?`, [req.user.id, t.id]);
  res.json({ data: shape(await findTemplate(companyId, t.id)) });
});

/** Letterhead image for the editor preview. */
router.get("/:templateId/letterhead/:which", async (req, res, next) => {
  const t = await findTemplate(Number(req.params.companyId), req.params.templateId);
  const key = { header: t.header_image_key, footer: t.footer_image_key }[req.params.which];
  if (!key) throw notFound("Letterhead");
  sendImage(res, next, key);
});

function sendImage(res, next, key) {
  const ext = key.split(".").pop();
  res.setHeader("Content-Type", { png: "image/png", jpg: "image/jpeg", webp: "image/webp" }[ext] ?? "application/octet-stream");
  res.setHeader("Cache-Control", "private, max-age=86400, immutable");
  const s = storage.stream(key);
  s.on("error", () => (res.headersSent ? res.destroy() : next(notFound("Letterhead"))));
  s.pipe(res);
}

router.post("/:templateId/status", validate(z.object({ status: z.enum(["active", "archived"]) })), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const t = await findTemplate(companyId, req.params.templateId);
  await pool.query("UPDATE offer_letter_templates SET status = ?, updated_by = ? WHERE id = ?", [req.valid.body.status, req.user.id, t.id]);
  await audit(req, { action: req.valid.body.status === "archived" ? "archive" : "restore", entityType: "offer_template", entityId: t.id, companyId, summary: t.name });
  res.json({ data: shape(await findTemplate(companyId, t.id)) });
});

module.exports = router;
module.exports.sendImage = sendImage;
