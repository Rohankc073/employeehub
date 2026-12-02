const express = require("express");
const { z } = require("zod");
const { pool, withTransaction } = require("../../db/pool");
const { validate, numericParam } = require("../../lib/validate");
const { listQuerySchema, likeTerm, pageMeta } = require("../../lib/pagination");
const { audit, diff } = require("../../lib/audit");
const { notFound, conflict, badRequest } = require("../../lib/errors");
const { requireRole, requireCompanyAccess } = require("../../middleware/auth");
const { OFFICE_NAMES, officeOf } = require("../../lib/offices");

const router = express.Router();
router.param("companyId", numericParam);

const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
const PALETTE = ["#0F6E66", "#3B5BA9", "#8A4FB0", "#B4621A", "#B23A56", "#2F7D32", "#1E6F9F", "#7A5C2E", "#5B5FC7", "#A23B2A"];

const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

const companyBody = z.object({
  name: z.string().trim().min(2, "Enter the company name.").max(160),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,12}$/, "Use 2–12 letters or numbers, no spaces."),
  color: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, "Pick a colour.")
    .optional(),
  address_line1: optionalText(200),
  address_line2: optionalText(200),
  city: optionalText(100),
  state: optionalText(100),
  postal_code: optionalText(20),
  // One of the office countries the app supports (decides local time, currency and labels).
  country: z.enum(OFFICE_NAMES, { message: "Pick the country the office is in." }).optional(),
  contact_email: z
    .union([z.literal(""), z.string().trim().toLowerCase().email("Enter a valid email address.").max(190)])
    .optional()
    .nullable()
    .transform((v) => v || null),
  contact_phone: optionalText(30),
  weekly_off_days: z.array(z.enum(DAYS)).max(6, "At least one working day is needed.").default(["SUN"]),
});

const FIELDS = [
  "name",
  "code",
  "color",
  "address_line1",
  "address_line2",
  "city",
  "state",
  "postal_code",
  "country",
  "contact_email",
  "contact_phone",
  "weekly_off_days",
];

function toRow(c) {
  return { ...c, weekly_off_days: c.weekly_off_days ? c.weekly_off_days.split(",") : [] };
}

function toDb(body) {
  const out = {};
  for (const k of FIELDS) if (body[k] !== undefined) out[k] = k === "weekly_off_days" ? body[k].join(",") : body[k];
  return out;
}

async function ensureCodeFree(code, exceptId = null) {
  const [rows] = await pool.query("SELECT id FROM companies WHERE code = ? AND id <> ?", [code, exceptId ?? 0]);
  if (rows.length) throw conflict(`Code ${code} is already used by another company.`);
}

async function findCompany(id) {
  const [rows] = await pool.query("SELECT * FROM companies WHERE id = ?", [id]);
  if (!rows[0]) throw notFound("Company");
  return rows[0];
}

const listSchema = listQuerySchema(["name", "code", "created_at", "hr_count"], {
  status: z.enum(["active", "archived", "all"]).default("active"),
});

router.get("/", requireRole("super_admin"), validate(listSchema, "query"), async (req, res) => {
  const { page, pageSize, q, sort, order, status } = req.valid.query;
  const where = [];
  const params = [];
  if (status !== "all") {
    where.push("c.status = ?");
    params.push(status);
  }
  if (q) {
    where.push("(c.name LIKE ? OR c.code LIKE ? OR c.city LIKE ?)");
    const t = likeTerm(q);
    params.push(t, t, t);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const sortSql = { name: "c.name", code: "c.code", created_at: "c.created_at", hr_count: "hr_count" }[sort];

  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM companies c ${whereSql}`, params);
  const [rows] = await pool.query(
    `SELECT c.*, (SELECT COUNT(*) FROM user_companies uc JOIN users u ON u.id = uc.user_id
                  WHERE uc.company_id = c.id AND u.status = 'active') AS hr_count
     FROM companies c ${whereSql}
     ORDER BY ${sortSql} ${order === "desc" ? "DESC" : "ASC"}, c.id ASC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize]
  );

  res.json({ data: rows.map(toRow), meta: pageMeta({ page, pageSize }, total) });
});

router.post("/", requireRole("super_admin"), validate(companyBody), async (req, res) => {
  const body = req.valid.body;
  await ensureCodeFree(body.code);

  if (!body.color) {
    const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM companies");
    body.color = PALETTE[n % PALETTE.length];
  }

  const row = toDb(body);
  const [r] = await pool.query("INSERT INTO companies SET ?, created_by = ?", [row, req.user.id]);
  await audit(req, { action: "create", entityType: "company", entityId: r.insertId, companyId: r.insertId, summary: body.name });
  res.status(201).json({ data: toRow(await findCompany(r.insertId)) });
});

router.get("/:companyId", requireCompanyAccess(), async (req, res) => {
  res.json({ data: toRow(await findCompany(req.params.companyId)) });
});

router.patch("/:companyId", requireRole("super_admin"), validate(companyBody.partial()), async (req, res) => {
  const id = Number(req.params.companyId);
  const before = await findCompany(id);
  const body = req.valid.body;
  if (body.code && body.code !== before.code) await ensureCodeFree(body.code, id);
  // Nepal offices count attendance and payroll in Nepali months. Saved payroll keeps its
  // month keys, so once there is any, the office can't move into or out of Nepal.
  if (body.country && officeOf(body.country).calendar !== officeOf(before.country).calendar) {
    const [[used]] = await pool.query(
      "SELECT (SELECT COUNT(*) FROM payroll_runs WHERE company_id = ?) + (SELECT COUNT(*) FROM payroll_adjustments WHERE company_id = ?) AS n",
      [id, id]
    );
    if (Number(used.n)) {
      const nepal = officeOf(before.country).calendar === "bs";
      throw conflict(
        `${before.name} already has payroll in ${nepal ? "Nepali" : "English"} months, so its office can't be moved ${nepal ? "out of" : "to"} Nepal. Make a new company for the ${nepal ? "new" : "Nepal"} office instead.`
      );
    }
  }

  const row = toDb(body);
  if (Object.keys(row).length) await pool.query("UPDATE companies SET ? WHERE id = ?", [row, id]);
  await audit(req, { action: "update", entityType: "company", entityId: id, companyId: id, summary: before.name, changes: diff(before, row) });
  res.json({ data: toRow(await findCompany(id)) });
});

router.post(
  "/:companyId/status",
  requireRole("super_admin"),
  validate(z.object({ status: z.enum(["active", "archived"]) })),
  async (req, res) => {
    const id = Number(req.params.companyId);
    const before = await findCompany(id);
    await pool.query("UPDATE companies SET status = ? WHERE id = ?", [req.valid.body.status, id]);
    await audit(req, {
      action: req.valid.body.status === "archived" ? "archive" : "restore",
      entityType: "company",
      entityId: id,
      companyId: id,
      summary: before.name,
    });
    res.json({ data: toRow(await findCompany(id)) });
  }
);

// ---- Which HR accounts manage this company ----

async function companyHrs(companyId) {
  const [rows] = await pool.query(
    `SELECT u.id, u.name, u.email, u.status FROM user_companies uc JOIN users u ON u.id = uc.user_id
     WHERE uc.company_id = ? AND u.role = 'hr' ORDER BY u.name`,
    [companyId]
  );
  return rows;
}

router.get("/:companyId/hr-accounts", requireRole("super_admin"), async (req, res) => {
  await findCompany(req.params.companyId);
  res.json({ data: await companyHrs(req.params.companyId) });
});

/** Replace the set of HR accounts linked to this company. Other companies those people manage are untouched. */
router.put(
  "/:companyId/hr-accounts",
  requireRole("super_admin"),
  validate(z.object({ userIds: z.array(z.coerce.number().int().positive()).max(500) })),
  async (req, res) => {
    const id = Number(req.params.companyId);
    const company = await findCompany(id);
    const userIds = [...new Set(req.valid.body.userIds)];
    if (userIds.length) {
      const [found] = await pool.query("SELECT id FROM users WHERE id IN (?) AND role = 'hr'", [userIds]);
      if (found.length !== userIds.length) throw badRequest("One of the selected HR accounts no longer exists.");
    }
    const before = (await companyHrs(id)).map((u) => u.id);

    await withTransaction(async (conn) => {
      await conn.query(
        "DELETE uc FROM user_companies uc JOIN users u ON u.id = uc.user_id WHERE uc.company_id = ? AND u.role = 'hr'",
        [id]
      );
      if (userIds.length) await conn.query("INSERT INTO user_companies (user_id, company_id) VALUES ?", [userIds.map((u) => [u, id])]);
      await audit(
        req,
        { action: "set_hr", entityType: "company", entityId: id, companyId: id, summary: company.name, changes: { hrIds: [before, userIds] } },
        conn
      );
    });

    res.json({ data: await companyHrs(id) });
  }
);

module.exports = router;
module.exports.PALETTE = PALETTE;
