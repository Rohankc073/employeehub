const express = require("express");
const { z } = require("zod");
const { pool, withTransaction } = require("../../db/pool");
const { validate, numericParam } = require("../../lib/validate");
const { listQuerySchema, likeTerm, pageMeta } = require("../../lib/pagination");
const { audit, diff } = require("../../lib/audit");
const { decrypt } = require("../../lib/crypto");
const { badRequest, notFound } = require("../../lib/errors");
const { createEmployeeSchema, updateEmployeeSchema, convertSchema } = require("./employees.schemas");
const svc = require("./employees.service");
const storage = require("../../lib/storage");

const router = express.Router({ mergeParams: true });
router.param("employeeId", numericParam);

const STATUS_GROUPS = {
  current: ["active", "on_notice"],
  candidates: ["candidate"],
  former: ["exited", "not_joined"],
  open: ["candidate", "active", "on_notice"],
  all: ["candidate", "active", "on_notice", "exited", "not_joined"],
};

const listSchema = listQuerySchema(["full_name", "employee_code", "joining_date", "created_at", "expected_joining_date"], {
  nationality: z.string().regex(/^[A-Za-z]{2}$/).optional(),
  status: z.enum(Object.keys(STATUS_GROUPS)).default("current"),
  departmentId: z.coerce.number().int().positive().optional(),
  designationId: z.coerce.number().int().positive().optional(),
  employmentType: z.enum(["full_time", "part_time", "contract", "intern"]).optional(),
});

router.get("/", validate(listSchema, "query"), async (req, res) => {
  const { page, pageSize, q, sort, order, status, departmentId, designationId, employmentType, nationality } = req.valid.query;
  const where = ["e.company_id = ?", "e.status IN (?)"];
  const params = [Number(req.params.companyId), STATUS_GROUPS[status]];

  if (q) {
    const t = likeTerm(q);
    where.push("(e.full_name LIKE ? OR e.employee_code LIKE ? OR e.phone LIKE ? OR e.work_email LIKE ? OR e.personal_email LIKE ? OR e.passport_number LIKE ?)");
    params.push(t, t, t, t, t, t);
  }
  if (departmentId) (where.push("e.department_id = ?"), params.push(departmentId));
  if (designationId) (where.push("e.designation_id = ?"), params.push(designationId));
  if (employmentType) (where.push("e.employment_type = ?"), params.push(employmentType));
  if (nationality) (where.push("e.nationality = ?"), params.push(nationality.toUpperCase()));

  const whereSql = `WHERE ${where.join(" AND ")}`;
  const dir = order === "desc" ? "DESC" : "ASC";
  // NULL dates sort last either way.
  const orderSql = ["joining_date", "expected_joining_date"].includes(sort) ? `e.${sort} IS NULL, e.${sort} ${dir}` : `e.${sort} ${dir}`;

  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM employees e ${whereSql}`, params);
  const [rows] = await pool.query(
    `SELECT e.id, e.employee_code, e.full_name, e.status, e.work_email, e.personal_email, e.phone, e.employment_type,
            e.joining_date, e.expected_joining_date, e.work_location, e.created_at, e.nationality,
            d.name AS department_name, g.name AS designation_name, m.full_name AS manager_name
     FROM employees e
     LEFT JOIN departments d ON d.id = e.department_id
     LEFT JOIN designations g ON g.id = e.designation_id
     LEFT JOIN employees m ON m.id = e.reporting_manager_id
     ${whereSql}
     ORDER BY ${orderSql}, e.id ASC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize]
  );

  res.json({ data: rows, meta: pageMeta({ page, pageSize }, total) });
});

router.post("/", validate(createEmployeeSchema), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const input = req.valid.body;
  const cols = svc.toColumns(input);
  await svc.checkReferences(companyId, cols);

  const id = await withTransaction(async (conn) => {
    if (input.status === "active") {
      if (cols.employee_code) await svc.ensureCodeFree(conn, companyId, cols.employee_code);
      else cols.employee_code = await svc.nextEmployeeCode(conn, companyId);
    } else {
      cols.employee_code = null;
    }

    const [r] = await conn.query("INSERT INTO employees SET ?", [
      { ...cols, company_id: companyId, status: input.status, created_by: req.user.id, updated_by: req.user.id },
    ]);
    await audit(
      req,
      { action: "create", entityType: input.status === "candidate" ? "candidate" : "employee", entityId: r.insertId, companyId, summary: cols.first_name },
      conn
    );
    return r.insertId;
  });

  res.status(201).json({ data: svc.serialize(await svc.findEmployee(companyId, id)) });
});

router.get("/:employeeId", async (req, res) => {
  const row = await svc.findEmployee(req.params.companyId, req.params.employeeId);
  const [[docs]] = await pool.query("SELECT COUNT(*) AS n FROM employee_documents WHERE employee_id = ? AND deleted_at IS NULL", [row.id]);
  const [[held]] = await pool.query("SELECT COUNT(*) AS n FROM asset_assignments WHERE employee_id = ? AND returned_on IS NULL", [row.id]);
  res.json({ data: { ...svc.serialize(row), document_count: docs.n, asset_count: held.n } });
});

router.patch("/:employeeId", validate(updateEmployeeSchema), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const employeeId = Number(req.params.employeeId);
  const before = await svc.findEmployee(companyId, employeeId);
  const cols = svc.toColumns(req.valid.body);
  await svc.checkReferences(companyId, cols, employeeId);

  if ("employee_code" in cols) {
    if (before.status === "candidate") delete cols.employee_code;
    else if (!cols.employee_code) throw badRequest("Employee ID can't be empty.", { fields: { employee_code: "Employee ID can't be empty." } });
    else await svc.ensureCodeFree(pool, companyId, cols.employee_code, employeeId);
  }

  if (Object.keys(cols).length) {
    await pool.query("UPDATE employees SET ?, updated_by = ? WHERE id = ? AND company_id = ?", [cols, req.user.id, employeeId, companyId]);
  }
  // Never put encrypted values or their last-4 into the audit trail.
  const safe = Object.fromEntries(Object.entries(cols).filter(([k]) => !/_enc$|_last4$/.test(k)));
  const changes = diff(before, safe);
  if ("national_id_enc" in cols) changes.national_id_number = ["(hidden)", "(changed)"];
  await audit(req, { action: "update", entityType: "employee", entityId: employeeId, companyId, summary: before.full_name, changes });

  res.json({ data: svc.serialize(await svc.findEmployee(companyId, employeeId)) });
});

/** Candidate has joined: give them an employee ID and make them active. */
router.post("/:employeeId/convert", validate(convertSchema), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const employeeId = Number(req.params.employeeId);
  const { joining_date, probation_end_date, employee_code } = req.valid.body;

  await withTransaction(async (conn) => {
    const [[row]] = await conn.query("SELECT status, full_name FROM employees WHERE id = ? AND company_id = ? FOR UPDATE", [employeeId, companyId]);
    if (!row) throw notFound("Candidate");
    if (row.status !== "candidate") throw badRequest("Only candidates can be converted to employees.");

    let code = employee_code;
    if (code) await svc.ensureCodeFree(conn, companyId, code);
    else code = await svc.nextEmployeeCode(conn, companyId);

    await conn.query(
      "UPDATE employees SET status = 'active', employee_code = ?, joining_date = ?, probation_end_date = COALESCE(?, probation_end_date), updated_by = ? WHERE id = ?",
      [code, joining_date, probation_end_date, req.user.id, employeeId]
    );
    await audit(req, { action: "convert", entityType: "employee", entityId: employeeId, companyId, summary: row.full_name, changes: { employee_code: [null, code], joining_date: [null, joining_date] } }, conn);
  });

  res.json({ data: svc.serialize(await svc.findEmployee(companyId, employeeId)) });
});

/** Candidate declined or didn't turn up. Kept for the record under "Former". */
router.post("/:employeeId/not-joined", validate(z.object({ reason: z.string().trim().max(500).optional() })), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const employeeId = Number(req.params.employeeId);
  const before = await svc.findEmployee(companyId, employeeId);
  if (before.status !== "candidate") throw badRequest("Only candidates can be marked as not joined.");

  const note = req.valid.body.reason ? `Did not join: ${req.valid.body.reason}` : null;
  await pool.query(
    "UPDATE employees SET status = 'not_joined', notes = IF(? IS NULL, notes, CONCAT_WS('\\n\\n', notes, ?)), updated_by = ? WHERE id = ?",
    [note, note, req.user.id, employeeId]
  );
  await audit(req, { action: "not_joined", entityType: "candidate", entityId: employeeId, companyId, summary: before.full_name });
  res.json({ data: svc.serialize(await svc.findEmployee(companyId, employeeId)) });
});

// Delete a candidate who never started (still a candidate, or marked "did not join").
// People who have worked here are never deleted: their attendance, pay and exit stay on record.
router.delete("/:employeeId", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const employeeId = Number(req.params.employeeId);
  const files = await withTransaction(async (conn) => {
    const [[row]] = await conn.query("SELECT id, full_name, status FROM employees WHERE id = ? AND company_id = ? FOR UPDATE", [employeeId, companyId]);
    if (!row) throw notFound("Employee");
    if (!["candidate", "not_joined"].includes(row.status))
      throw badRequest("Only candidates can be deleted. Someone who has joined stays on record; use Start exit when they leave.");
    const [[held]] = await conn.query("SELECT COUNT(*) AS n FROM asset_assignments WHERE employee_id = ?", [employeeId]);
    if (Number(held.n)) throw badRequest("This candidate has assets on record. Remove those first.");
    const [docs] = await conn.query("SELECT storage_key FROM employee_documents WHERE employee_id = ?", [employeeId]);
    await conn.query("DELETE FROM employees WHERE id = ? AND company_id = ?", [employeeId, companyId]);
    await audit(req, { action: "delete", entityType: "candidate", entityId: employeeId, companyId, summary: `${row.full_name} (${row.status === "candidate" ? "candidate" : "did not join"}) deleted` }, conn);
    return docs.map((d) => d.storage_key);
  });
  // Their uploaded files go too, once the record is gone.
  await Promise.all(files.map((k) => storage.remove(k).catch(() => {})));
  res.status(204).end();
});

/** Full home-country ID number. Every view is recorded in the audit log. */
router.get("/:employeeId/sensitive", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const row = await svc.findEmployee(companyId, req.params.employeeId);
  await audit(req, { action: "view_sensitive", entityType: "employee", entityId: row.id, companyId, summary: row.full_name });
  res.json({ data: { national_id_number: decrypt(row.national_id_enc) } });
});

module.exports = router;
