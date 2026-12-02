const express = require("express");
const multer = require("multer");
const { z } = require("zod");
const { pool } = require("../../db/pool");
const env = require("../../config/env");
const storage = require("../../lib/storage");
const { uploadGate } = require("../../lib/concurrency");
const { validate, numericParam } = require("../../lib/validate");
const { audit } = require("../../lib/audit");
const { AppError, badRequest, notFound } = require("../../lib/errors");
const { findEmployee } = require("./employees.service");

const router = express.Router({ mergeParams: true });
router.param("documentId", numericParam);

// emirates_id / visa / labour_card stay valid so older uploads keep their labels; the app no longer asks for them.
const CATEGORIES = ["offer_letter", "contract", "passport", "national_id", "emirates_id", "visa", "labour_card", "family_book", "education", "experience", "photo", "other"];

// The file's real type comes from its first bytes, not from its name or the browser's claim.
const SIGNATURES = [
  { mime: "application/pdf", ext: ".pdf", test: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  { mime: "image/png", ext: ".png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/jpeg", ext: ".jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/webp", ext: ".webp", test: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
  {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ext: ".docx",
    test: (b, name) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04 && /\.docx$/i.test(name),
  },
];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 5 },
});

function receiveFile(req, res, next) {
  upload.single("file")(req, res, (err) => {
    if (err?.code === "LIMIT_FILE_SIZE") return next(new AppError(413, "TOO_LARGE", `Files can be up to ${env.MAX_UPLOAD_MB} MB.`));
    if (err) return next(badRequest("The upload didn't come through. Try again."));
    next();
  });
}

const metaSchema = z.object({
  category: z.enum(CATEGORIES).default("other"),
  title: z.string().trim().max(160).optional(),
});

const cleanName = (name) => name.replace(/[^\w.\- ()]+/g, "_").slice(0, 200) || "document";

router.get("/", async (req, res) => {
  const companyId = Number(req.params.companyId);
  await findEmployee(companyId, req.params.employeeId);
  const [rows] = await pool.query(
    `SELECT d.id, d.category, d.title, d.file_name, d.mime_type, d.size_bytes, d.created_at, u.name AS uploaded_by_name
     FROM employee_documents d LEFT JOIN users u ON u.id = d.uploaded_by
     WHERE d.employee_id = ? AND d.company_id = ? AND d.deleted_at IS NULL
     ORDER BY d.created_at DESC LIMIT 500`,
    [req.params.employeeId, companyId]
  );
  res.json({ data: rows });
});

router.post("/", uploadGate, receiveFile, validate(metaSchema), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const employee = await findEmployee(companyId, req.params.employeeId);
  const file = req.file;
  if (!file) throw badRequest("Choose a file to upload.", { fields: { file: "Choose a file to upload." } });

  const type = SIGNATURES.find((s) => s.test(file.buffer, file.originalname));
  if (!type) throw new AppError(415, "UNSUPPORTED_FILE", "Upload a PDF, Word (.docx), JPG, PNG or WebP file.");

  const key = await storage.put(file.buffer, { companyId, ext: type.ext });
  const fileName = cleanName(file.originalname);
  const title = req.valid.body.title || fileName.replace(/\.[^.]+$/, "");

  try {
    const [r] = await pool.query("INSERT INTO employee_documents SET ?", [
      {
        company_id: companyId,
        employee_id: employee.id,
        category: req.valid.body.category,
        title,
        file_name: fileName,
        storage_key: key,
        mime_type: type.mime,
        size_bytes: file.size,
        uploaded_by: req.user.id,
      },
    ]);
    await audit(req, { action: "upload", entityType: "document", entityId: r.insertId, companyId, summary: `${employee.full_name}: ${title}` });
    res.status(201).json({ data: { id: r.insertId, category: req.valid.body.category, title, file_name: fileName, mime_type: type.mime, size_bytes: file.size } });
  } catch (err) {
    await storage.remove(key).catch(() => {});
    throw err;
  }
});

async function findDocument(req) {
  const [[doc]] = await pool.query(
    "SELECT * FROM employee_documents WHERE id = ? AND employee_id = ? AND company_id = ? AND deleted_at IS NULL",
    [req.params.documentId, req.params.employeeId, req.params.companyId]
  );
  if (!doc) throw notFound("Document");
  return doc;
}

router.get("/:documentId/download", async (req, res, next) => {
  const doc = await findDocument(req);
  const viewable = req.query.inline === "1" && (doc.mime_type === "application/pdf" || doc.mime_type.startsWith("image/"));
  const encoded = encodeURIComponent(doc.file_name);
  res.setHeader("Content-Type", doc.mime_type);
  res.setHeader("Content-Length", doc.size_bytes);
  res.setHeader("Content-Disposition", `${viewable ? "inline" : "attachment"}; filename="${doc.file_name.replace(/"/g, "")}"; filename*=UTF-8''${encoded}`);
  res.setHeader("Cache-Control", "private, no-store");
  // Allow the browser's own PDF/image viewer, nothing else.
  res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; object-src 'self'; frame-ancestors 'self'");
  const s = storage.stream(doc.storage_key);
  s.on("error", (err) => (res.headersSent ? res.destroy(err) : next(notFound("File"))));
  s.pipe(res);
});

router.delete("/:documentId", async (req, res) => {
  const doc = await findDocument(req);
  await pool.query("UPDATE employee_documents SET deleted_at = UTC_TIMESTAMP() WHERE id = ?", [doc.id]);
  await audit(req, { action: "delete", entityType: "document", entityId: doc.id, companyId: doc.company_id, summary: doc.title });
  res.status(204).end();
});

module.exports = router;
module.exports.CATEGORIES = CATEGORIES;
