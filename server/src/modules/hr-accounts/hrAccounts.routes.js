const express = require("express");
const { z } = require("zod");
const { pool, withTransaction } = require("../../db/pool");
const { validate, numericParam } = require("../../lib/validate");
const { listQuerySchema, likeTerm, pageMeta } = require("../../lib/pagination");
const { audit, diff } = require("../../lib/audit");
const { hashPassword, passwordSchema } = require("../../lib/password");
const { notFound, conflict, badRequest } = require("../../lib/errors");
const { requireRole } = require("../../middleware/auth");

const router = express.Router();
router.use(requireRole("super_admin"));
router.param("id", numericParam);

const baseFields = {
  name: z.string().trim().min(2, "Enter the person's name.").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address.").max(190),
  phone: z
    .string()
    .trim()
    .max(30)
    .optional()
    .nullable()
    .transform((v) => v || null),
  companyIds: z.array(z.coerce.number().int().positive()).max(500).default([]),
};

const createSchema = z.object({ ...baseFields, password: passwordSchema });
const updateSchema = z.object(baseFields).partial();

async function ensureEmailFree(email, exceptId = 0) {
  const [rows] = await pool.query("SELECT id FROM users WHERE email = ? AND id <> ?", [email, exceptId]);
  if (rows.length) throw conflict("Another account already uses this email.");
}

async function ensureCompaniesExist(ids) {
  if (!ids.length) return;
  const [rows] = await pool.query("SELECT id FROM companies WHERE id IN (?)", [ids]);
  if (rows.length !== new Set(ids).size) throw badRequest("One of the selected companies no longer exists.");
}

async function setCompanies(conn, userId, ids) {
  await conn.query("DELETE FROM user_companies WHERE user_id = ?", [userId]);
  const unique = [...new Set(ids)];
  if (unique.length) await conn.query("INSERT INTO user_companies (user_id, company_id) VALUES ?", [unique.map((c) => [userId, c])]);
}

async function findAccount(id) {
  const [rows] = await pool.query(
    "SELECT id, name, email, phone, status, last_login_at, created_at FROM users WHERE id = ? AND role = 'hr'",
    [id]
  );
  if (!rows[0]) throw notFound("HR account");
  const [companies] = await pool.query(
    "SELECT c.id, c.name, c.code, c.color FROM user_companies uc JOIN companies c ON c.id = uc.company_id WHERE uc.user_id = ? ORDER BY c.name",
    [id]
  );
  return { ...rows[0], companies };
}

const listSchema = listQuerySchema(["name", "email", "last_login_at", "created_at"], {
  status: z.enum(["active", "disabled", "all"]).default("all"),
  companyId: z.coerce.number().int().positive().optional(),
});

router.get("/", validate(listSchema, "query"), async (req, res) => {
  const { page, pageSize, q, sort, order, status, companyId } = req.valid.query;
  const where = ["u.role = 'hr'"];
  const params = [];
  if (status !== "all") {
    where.push("u.status = ?");
    params.push(status);
  }
  if (q) {
    where.push("(u.name LIKE ? OR u.email LIKE ? OR u.phone LIKE ?)");
    const t = likeTerm(q);
    params.push(t, t, t);
  }
  if (companyId) {
    where.push("EXISTS (SELECT 1 FROM user_companies x WHERE x.user_id = u.id AND x.company_id = ?)");
    params.push(companyId);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;

  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM users u ${whereSql}`, params);
  const [rows] = await pool.query(
    `SELECT u.id, u.name, u.email, u.phone, u.status, u.last_login_at, u.created_at
     FROM users u ${whereSql}
     ORDER BY u.${sort} ${order === "desc" ? "DESC" : "ASC"}, u.id ASC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize]
  );

  // One query for every row's companies instead of one per row.
  const byUser = new Map(rows.map((r) => [r.id, []]));
  if (rows.length) {
    const [links] = await pool.query(
      `SELECT uc.user_id, c.id, c.name, c.code, c.color FROM user_companies uc
       JOIN companies c ON c.id = uc.company_id WHERE uc.user_id IN (?) ORDER BY c.name`,
      [rows.map((r) => r.id)]
    );
    for (const { user_id, ...c } of links) byUser.get(user_id).push(c);
  }

  res.json({ data: rows.map((r) => ({ ...r, companies: byUser.get(r.id) })), meta: pageMeta({ page, pageSize }, total) });
});

router.get("/:id", async (req, res) => {
  res.json({ data: await findAccount(req.params.id) });
});

router.post("/", validate(createSchema), async (req, res) => {
  const { name, email, phone, password, companyIds } = req.valid.body;
  await ensureEmailFree(email);
  await ensureCompaniesExist(companyIds);
  const hash = await hashPassword(password);

  const id = await withTransaction(async (conn) => {
    const [r] = await conn.query(
      "INSERT INTO users (name, email, phone, password_hash, role, created_by, password_changed_at) VALUES (?, ?, ?, ?, 'hr', ?, UTC_TIMESTAMP())",
      [name, email, phone, hash, req.user.id]
    );
    await setCompanies(conn, r.insertId, companyIds);
    await audit(req, { action: "create", entityType: "hr_account", entityId: r.insertId, summary: email, changes: { companyIds } }, conn);
    return r.insertId;
  });

  res.status(201).json({ data: await findAccount(id) });
});

router.patch("/:id", validate(updateSchema), async (req, res) => {
  const id = Number(req.params.id);
  const before = await findAccount(id);
  const { companyIds, ...fields } = req.valid.body;
  if (fields.email && fields.email !== before.email) await ensureEmailFree(fields.email, id);
  if (companyIds) await ensureCompaniesExist(companyIds);

  await withTransaction(async (conn) => {
    if (Object.keys(fields).length) await conn.query("UPDATE users SET ? WHERE id = ?", [fields, id]);
    if (companyIds) await setCompanies(conn, id, companyIds);
    const changes = diff(before, fields);
    if (companyIds) changes.companyIds = [before.companies.map((c) => c.id), companyIds];
    await audit(req, { action: "update", entityType: "hr_account", entityId: id, summary: before.email, changes }, conn);
  });

  res.json({ data: await findAccount(id) });
});

router.post("/:id/status", validate(z.object({ status: z.enum(["active", "disabled"]) })), async (req, res) => {
  const id = Number(req.params.id);
  const before = await findAccount(id);
  await pool.query("UPDATE users SET status = ? WHERE id = ?", [req.valid.body.status, id]);
  await audit(req, {
    action: req.valid.body.status === "disabled" ? "disable" : "enable",
    entityType: "hr_account",
    entityId: id,
    summary: before.email,
  });
  res.json({ data: await findAccount(id) });
});

router.post("/:id/reset-password", validate(z.object({ password: passwordSchema })), async (req, res) => {
  const id = Number(req.params.id);
  const before = await findAccount(id);
  const hash = await hashPassword(req.valid.body.password);
  // Bumping password_changed_at signs the person out everywhere; unlocking lets them in straight away.
  await pool.query(
    "UPDATE users SET password_hash = ?, password_changed_at = UTC_TIMESTAMP(), failed_login_count = 0, locked_until = NULL WHERE id = ?",
    [hash, id]
  );
  await audit(req, { action: "reset_password", entityType: "hr_account", entityId: id, summary: before.email });
  res.json({ ok: true });
});

module.exports = router;
