const express = require("express");
const { z } = require("zod");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const { pool, withTransaction } = require("../../db/pool");
const env = require("../../config/env");
const storage = require("../../lib/storage");
const { validate, numericParam } = require("../../lib/validate");
const { listQuerySchema, likeTerm, pageMeta } = require("../../lib/pagination");
const { audit } = require("../../lib/audit");
const { badRequest, conflict, notFound } = require("../../lib/errors");
const { countryName } = require("./countries");
const { sanitizeLetterHtml, fillFields } = require("./letterHtml");
const { decrypt } = require("../../lib/crypto");
const { renderPdf } = require("./pdf");
const { sendImage } = require("./templates.routes");

const router = express.Router({ mergeParams: true });
router.param("letterId", numericParam);

// PDF rendering is heavy; keep a separate, tighter ceiling.
const pdfLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: () => env.isTest,
  keyGenerator: (req) => `pdf:${req.session?.userId ?? ipKeyGenerator(req.ip)}`,
  handler: (_req, res) => res.status(429).json({ error: { code: "RATE_LIMITED", message: "Too many PDFs at once. Wait a minute and try again." } }),
});

/** Show ID numbers the way they're printed: Aadhaar as 4123 5566 7788. */
function formatNationalId(nationality, id) {
  if (!id) return null;
  if (nationality === "IN" && /^\d{12}$/.test(id)) return id.replace(/(\d{4})(?=\d)/g, "$1 ");
  return id;
}

const parse = (v) => (typeof v === "string" ? JSON.parse(v) : v);
const EMPLOYMENT = { full_time: "Full time", part_time: "Part time", contract: "Contract", intern: "Internship" };

/** Values for each field, taken from the employee and company where the field says so. */
function prefill(fields, emp, company) {
  const address = [company.address_line1, company.address_line2, company.city, company.state, company.country].filter(Boolean).join(", ");
  const from = {
    full_name: emp.full_name,
    first_name: emp.first_name,
    designation: emp.designation_name,
    department: emp.department_name,
    joining_date: emp.joining_date || emp.expected_joining_date,
    monthly_salary: emp.monthly_salary,
    nationality: countryName(emp.nationality),
    national_id_number: formatNationalId(emp.nationality, emp.national_id_enc ? decrypt(emp.national_id_enc) : null),
    passport_number: emp.passport_number,
    home_address: emp.permanent_address,
    work_location: emp.work_location,
    employee_code: emp.employee_code,
    probation_end_date: emp.probation_end_date,
    employment_type: EMPLOYMENT[emp.employment_type],
    personal_email: emp.personal_email,
    phone: emp.phone,
    company_name: company.name,
    company_address: address || null,
    today: new Date().toISOString().slice(0, 10),
  };
  return Object.fromEntries(fields.filter((f) => !f.formula).map((f) => [f.key, f.source && f.source !== "manual" ? (from[f.source] ?? "") : ""]));
}

async function loadPerson(conn, companyId, employeeId) {
  const [[emp]] = await conn.query(
    `SELECT e.*, d.name AS department_name, g.name AS designation_name FROM employees e
     LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN designations g ON g.id = e.designation_id
     WHERE e.id = ? AND e.company_id = ?`,
    [employeeId, companyId]
  );
  return emp;
}

async function findLetter(conn, companyId, id, lock = false) {
  const [[l]] = await conn.query(`SELECT * FROM offer_letters WHERE id = ? AND company_id = ?${lock ? " FOR UPDATE" : ""}`, [id, companyId]);
  if (!l) throw notFound("Offer letter");
  return { ...l, fields: parse(l.fields), values: parse(l.values) };
}

async function payload(companyId, letter) {
  const [[emp]] = await pool.query("SELECT id, full_name, employee_code, status FROM employees WHERE id = ?", [letter.employee_id]);
  const { header_image_key, footer_image_key, ...rest } = letter;
  return { ...rest, has_header: Boolean(header_image_key), has_footer: Boolean(footer_image_key), employee: emp, final_html: finalHtml(letter) };
}

const finalHtml = (l) => (l.custom_html ? l.custom_html : fillFields(l.body_html, l.fields, l.values));

const listSchema = listQuerySchema(["created_at", "updated_at"], {
  status: z.enum(["draft", "issued", "all"]).default("all"),
  employeeId: z.coerce.number().int().positive().optional(),
});

router.get("/", validate(listSchema, "query"), async (req, res) => {
  const { page, pageSize, q, status, employeeId, sort, order } = req.valid.query;
  const where = ["l.company_id = ?"];
  const params = [Number(req.params.companyId)];
  if (status !== "all") (where.push("l.status = ?"), params.push(status));
  if (employeeId) (where.push("l.employee_id = ?"), params.push(employeeId));
  if (q) {
    const t = likeTerm(q);
    where.push("(e.full_name LIKE ? OR l.title LIKE ?)");
    params.push(t, t);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM offer_letters l JOIN employees e ON e.id = l.employee_id ${whereSql}`, params);
  const [rows] = await pool.query(
    `SELECT l.id, l.title, l.status, l.created_at, l.updated_at, l.issued_at, l.document_id, l.employee_id,
            e.full_name, e.status AS employee_status, t.name AS template_name, u.name AS created_by_name
     FROM offer_letters l JOIN employees e ON e.id = l.employee_id
     LEFT JOIN offer_letter_templates t ON t.id = l.template_id
     LEFT JOIN users u ON u.id = l.created_by
     ${whereSql} ORDER BY l.${sort === "updated_at" ? "updated_at" : "created_at"} ${order === "asc" ? "ASC" : "DESC"}, l.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize]
  );
  res.json({ data: rows, meta: pageMeta({ page, pageSize }, total) });
});

/** Start a letter for one person from a template; fields are filled from their record. */
router.post("/", validate(z.object({ employee_id: z.coerce.number().int().positive("Pick the person."), template_id: z.coerce.number().int().positive("Pick a template.") })), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const { employee_id, template_id } = req.valid.body;

  const [[template]] = await pool.query("SELECT * FROM offer_letter_templates WHERE id = ? AND company_id = ? AND status = 'active'", [template_id, companyId]);
  if (!template) throw badRequest("That template isn't available.", { fields: { template_id: "Pick a template from this company." } });
  const emp = await loadPerson(pool, companyId, employee_id);
  if (!emp) throw badRequest("That person isn't in this company.", { fields: { employee_id: "Pick someone from this company." } });
  if (["exited", "not_joined"].includes(emp.status)) throw badRequest("Offer letters can only be made for candidates and current employees.");
  const [[company]] = await pool.query("SELECT * FROM companies WHERE id = ?", [companyId]);

  const fields = parse(template.fields);
  const [r] = await pool.query("INSERT INTO offer_letters SET ?", [
    {
      company_id: companyId,
      employee_id,
      template_id,
      title: `${template.name} – ${emp.full_name}`.slice(0, 200),
      body_html: template.body_html,
      fields: JSON.stringify(fields),
      values: JSON.stringify(prefill(fields, emp, company)),
      header_image_key: template.header_image_key,
      footer_image_key: template.footer_image_key,
      header_height_mm: template.header_height_mm,
      footer_height_mm: template.footer_height_mm,
      margin_mm: template.margin_mm,
      font_size_pt: template.font_size_pt,
      created_by: req.user.id,
      updated_by: req.user.id,
    },
  ]);
  await audit(req, { action: "create", entityType: "offer_letter", entityId: r.insertId, companyId, summary: `${template.name} for ${emp.full_name}` });
  res.status(201).json({ data: await payload(companyId, await findLetter(pool, companyId, r.insertId)) });
});

router.get("/:letterId", async (req, res) => {
  const companyId = Number(req.params.companyId);
  res.json({ data: await payload(companyId, await findLetter(pool, companyId, req.params.letterId)) });
});

const updateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  values: z.record(z.string(), z.union([z.string().max(2000), z.number(), z.null()])).optional(),
  // A string replaces the letter with hand-edited HTML; null goes back to template + fields.
  custom_html: z.string().max(5_000_000).nullable().optional(),
});

router.patch("/:letterId", validate(updateSchema), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const letter = await findLetter(pool, companyId, req.params.letterId);
  if (letter.status === "issued") throw conflict("This letter has been issued and can't be changed. Start a new one instead.");
  const changes = {};
  if (req.valid.body.title !== undefined) changes.title = req.valid.body.title;
  if (req.valid.body.values !== undefined) {
    // Calculated fields are never typed in.
    const allowed = new Set(letter.fields.filter((f) => !f.formula).map((f) => f.key));
    changes.values = JSON.stringify(Object.fromEntries(Object.entries({ ...letter.values, ...req.valid.body.values }).filter(([k]) => allowed.has(k))));
  }
  if (req.valid.body.custom_html !== undefined) changes.custom_html = req.valid.body.custom_html === null ? null : sanitizeLetterHtml(req.valid.body.custom_html);
  if (Object.keys(changes).length) await pool.query("UPDATE offer_letters SET ?, updated_by = ? WHERE id = ?", [changes, req.user.id, letter.id]);
  res.json({ data: await payload(companyId, await findLetter(pool, companyId, letter.id)) });
});

router.delete("/:letterId", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const letter = await findLetter(pool, companyId, req.params.letterId);
  if (letter.status === "issued") throw conflict("Issued letters are kept on record and can't be deleted.");
  await pool.query("DELETE FROM offer_letters WHERE id = ?", [letter.id]);
  await audit(req, { action: "delete", entityType: "offer_letter", entityId: letter.id, companyId, summary: letter.title });
  res.status(204).end();
});

const pdfName = (title) => `${title.replace(/[^\w\- ]+/g, "").trim().slice(0, 120) || "Offer letter"}.pdf`;

/** Draft preview as a PDF (not saved). */
router.get("/:letterId/preview.pdf", pdfLimiter, async (req, res) => {
  const companyId = Number(req.params.companyId);
  const letter = await findLetter(pool, companyId, req.params.letterId);
  const pdf = await renderPdf({ ...letter, html: finalHtml(letter) });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${pdfName(letter.title)}"`);
  res.setHeader("Content-Security-Policy", "default-src 'none'; object-src 'self'; frame-ancestors 'self'");
  res.send(pdf);
});

/** Final PDF: saved to the person's Documents as their offer letter; the letter is then locked. */
router.post("/:letterId/issue", pdfLimiter, async (req, res) => {
  const companyId = Number(req.params.companyId);
  const draft = await findLetter(pool, companyId, req.params.letterId);
  if (draft.status === "issued") throw conflict("This letter was already issued.");
  const pdf = await renderPdf({ ...draft, html: finalHtml(draft) });
  const key = await storage.put(pdf, { companyId, ext: ".pdf" });

  try {
    await withTransaction(async (conn) => {
      const letter = await findLetter(conn, companyId, draft.id, true);
      if (letter.status === "issued") throw conflict("This letter was already issued.");
      const [doc] = await conn.query("INSERT INTO employee_documents SET ?", [
        {
          company_id: companyId,
          employee_id: letter.employee_id,
          category: "offer_letter",
          title: letter.title,
          file_name: pdfName(letter.title),
          storage_key: key,
          mime_type: "application/pdf",
          size_bytes: pdf.length,
          uploaded_by: req.user.id,
        },
      ]);
      // Freeze exactly what was issued.
      await conn.query("UPDATE offer_letters SET status = 'issued', document_id = ?, issued_at = UTC_TIMESTAMP(), issued_by = ?, custom_html = ? WHERE id = ?", [
        doc.insertId,
        req.user.id,
        finalHtml(letter),
        letter.id,
      ]);
      await audit(req, { action: "issue", entityType: "offer_letter", entityId: letter.id, companyId, summary: letter.title }, conn);
    });
  } catch (err) {
    await storage.remove(key).catch(() => {});
    throw err;
  }
  res.json({ data: await payload(companyId, await findLetter(pool, companyId, draft.id)) });
});

router.get("/:letterId/letterhead/:which", async (req, res, next) => {
  const letter = await findLetter(pool, Number(req.params.companyId), req.params.letterId);
  const key = { header: letter.header_image_key, footer: letter.footer_image_key }[req.params.which];
  if (!key) throw notFound("Letterhead");
  sendImage(res, next, key);
});

module.exports = router;
