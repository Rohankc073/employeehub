// Monthly payroll. Until finalised, a month's pay is worked out live from attendance,
// salaries and that month's extra pay / deductions. Finalising saves the figures and
// locks the month's attendance; reopening throws the saved figures away again.
const express = require("express");
const { z } = require("zod");
const { pool, withTransaction } = require("../../db/pool");
const { validate, numericParam } = require("../../lib/validate");
const { audit } = require("../../lib/audit");
const { badRequest, conflict, notFound } = require("../../lib/errors");
const { parseMonth, monthEmployees, monthHolidays, monthMarks, summarise, computePay, round2 } = require("../attendance/month");

const router = express.Router({ mergeParams: true });
router.param("adjustmentId", numericParam);
router.param("employeeId", numericParam);

const ITEM_FIELDS = [
  "employee_id",
  "employee_code",
  "full_name",
  "designation",
  "department",
  "monthly_salary",
  "currency",
  "days_in_month",
  "employed_days",
  "present_days",
  "paid_leave_days",
  "sick_leave_days",
  "absent_days",
  "unpaid_leave_days",
  "half_days",
  "unmarked_days",
  "unpaid_days",
  "day_rate",
  "earned_salary",
  "additions",
  "deductions",
  "net_pay",
];
const NUMERIC = new Set(ITEM_FIELDS.filter((f) => !["employee_id", "employee_code", "full_name", "designation", "department", "currency"].includes(f)));

const monthLabel = (m) => new Date(`${m.period}T00:00:00Z`).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

async function findRun(conn, companyId, m, lock = false) {
  const [[run]] = await conn.query(
    `SELECT r.id, r.finalized_at, u.name AS finalized_by_name
     FROM payroll_runs r LEFT JOIN users u ON u.id = r.finalized_by
     WHERE r.company_id = ? AND r.period = ? ${lock ? "FOR UPDATE" : ""}`,
    [companyId, m.period]
  );
  return run ?? null;
}

async function loadAdjustments(conn, companyId, m) {
  const [rows] = await conn.query(
    `SELECT id, employee_id, kind, label, amount, created_at FROM payroll_adjustments
     WHERE company_id = ? AND period = ? ORDER BY id`,
    [companyId, m.period]
  );
  return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
}

/** Live figures for a month that isn't finalised. */
async function computeMonth(conn, companyId, m) {
  const [employees, holidays, marks, adjustments] = await Promise.all([
    monthEmployees(conn, companyId, m),
    monthHolidays(conn, companyId, m),
    monthMarks(conn, companyId, m),
    loadAdjustments(conn, companyId, m),
  ]);
  const holidayDates = new Set(holidays.map((h) => h.date));
  const items = employees.map((e) => {
    const own = marks.get(e.id) ?? {};
    return computePay(m, e, summarise(m, e, own, holidayDates), adjustments.filter((a) => a.employee_id === e.id));
  });
  return { items, adjustments };
}

async function savedItems(conn, runId) {
  const [rows] = await conn.query(`SELECT ${ITEM_FIELDS.join(", ")} FROM payroll_items WHERE run_id = ? ORDER BY full_name, employee_id`, [runId]);
  return rows.map((r) => {
    const out = { ...r };
    for (const f of NUMERIC) out[f] = Number(r[f]);
    out.salary_missing = !out.monthly_salary;
    return out;
  });
}

function totals(items) {
  const sum = (f) => round2(items.reduce((t, i) => t + i[f], 0));
  return {
    employees: items.length,
    salaries: sum("monthly_salary"),
    earned: sum("earned_salary"),
    additions: sum("additions"),
    deductions: sum("deductions"),
    absence_deductions: round2(items.reduce((t, i) => t + (i.monthly_salary - i.earned_salary > 0 ? i.monthly_salary - i.earned_salary : 0), 0)),
    net: sum("net_pay"),
    unmarked_days: items.reduce((t, i) => t + i.unmarked_days, 0),
    missing_salary: items.filter((i) => i.salary_missing).map((i) => i.full_name),
  };
}

async function monthPayroll(conn, companyId, m) {
  const run = await findRun(conn, companyId, m);
  const adjustments = await loadAdjustments(conn, companyId, m);
  const items = run ? await savedItems(conn, run.id) : (await computeMonth(conn, companyId, m)).items;
  return {
    month: m.month,
    status: run ? "finalized" : "draft",
    finalized_at: run?.finalized_at ?? null,
    finalized_by_name: run?.finalized_by_name ?? null,
    items,
    adjustments,
    totals: totals(items),
  };
}

const monthParam = (req) => parseMonth(req.params.month);

// List of finalised months for a year (open months aren't stored).
router.get("/", validate(z.object({ year: z.coerce.number().int().min(2000).max(2100) }), "query"), async (req, res) => {
  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(r.period, '%Y-%m') AS month, r.finalized_at, COUNT(i.id) AS employees, COALESCE(SUM(i.net_pay), 0) AS net
     FROM payroll_runs r LEFT JOIN payroll_items i ON i.run_id = r.id
     WHERE r.company_id = ? AND YEAR(r.period) = ?
     GROUP BY r.id ORDER BY r.period`,
    [req.params.companyId, req.valid.query.year]
  );
  res.json({ data: rows.map((r) => ({ ...r, net: Number(r.net) })) });
});

router.get("/:month", async (req, res) => {
  res.json({ data: await monthPayroll(pool, Number(req.params.companyId), monthParam(req)) });
});

// ---- Extra pay and deductions ----
const adjustmentSchema = z.object({
  employee_id: z.coerce.number().int().positive(),
  kind: z.enum(["addition", "deduction"]),
  label: z.string().trim().min(2, "Say what it's for, e.g. Bonus or Advance.").max(120),
  amount: z.coerce.number({ message: "Enter an amount." }).positive("Enter an amount above 0.").max(10_000_000),
});

router.post("/:month/adjustments", validate(adjustmentSchema), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const m = monthParam(req);
  const body = req.valid.body;
  const row = await withTransaction(async (conn) => {
    if (await findRun(conn, companyId, m, true)) throw conflict(`Payroll for ${monthLabel(m)} is finalised. Reopen it to make changes.`);
    const emp = (await monthEmployees(conn, companyId, m)).find((e) => e.id === body.employee_id);
    if (!emp) throw badRequest("That person isn't on this month's payroll.");
    const amount = round2(body.amount);
    const [r] = await conn.query("INSERT INTO payroll_adjustments SET ?", [
      { company_id: companyId, period: m.period, employee_id: emp.id, kind: body.kind, label: body.label, amount, created_by: req.user.id },
    ]);
    await audit(
      req,
      { action: `add_${body.kind}`, entityType: "payroll", entityId: r.insertId, companyId, summary: `${emp.full_name}: ${body.label} ${amount} (${m.month})` },
      conn
    );
    return { id: r.insertId, employee_id: emp.id, kind: body.kind, label: body.label, amount };
  });
  res.status(201).json({ data: row });
});

router.delete("/:month/adjustments/:adjustmentId", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const m = monthParam(req);
  await withTransaction(async (conn) => {
    if (await findRun(conn, companyId, m, true)) throw conflict(`Payroll for ${monthLabel(m)} is finalised. Reopen it to make changes.`);
    const [[a]] = await conn.query("SELECT id, label, amount FROM payroll_adjustments WHERE id = ? AND company_id = ? AND period = ?", [
      req.params.adjustmentId,
      companyId,
      m.period,
    ]);
    if (!a) throw notFound("Line");
    await conn.query("DELETE FROM payroll_adjustments WHERE id = ?", [a.id]);
    await audit(req, { action: "remove_adjustment", entityType: "payroll", entityId: a.id, companyId, summary: `${a.label} ${a.amount} (${m.month})` }, conn);
  });
  res.status(204).end();
});

// ---- Finalise / reopen ----
router.post("/:month/finalize", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const m = monthParam(req);
  const today = new Date().toISOString().slice(0, 10);
  if (m.start > today) throw badRequest(`${monthLabel(m)} hasn't started yet.`);

  await withTransaction(async (conn) => {
    // Lock the company row so two people can't finalise the same month at once.
    await conn.query("SELECT id FROM companies WHERE id = ? FOR UPDATE", [companyId]);
    if (await findRun(conn, companyId, m)) throw conflict(`Payroll for ${monthLabel(m)} is already finalised.`);
    const { items } = await computeMonth(conn, companyId, m);
    if (!items.length) throw badRequest(`Nobody was employed in ${monthLabel(m)}.`);
    const [r] = await conn.query("INSERT INTO payroll_runs SET ?", [
      { company_id: companyId, period: m.period, created_by: req.user.id, finalized_by: req.user.id, finalized_at: new Date() },
    ]);
    await conn.query(`INSERT INTO payroll_items (run_id, company_id, ${ITEM_FIELDS.join(", ")}) VALUES ?`, [
      items.map((i) => [r.insertId, companyId, ...ITEM_FIELDS.map((f) => i[f])]),
    ]);
    const t = totals(items);
    await audit(req, { action: "finalize", entityType: "payroll", entityId: r.insertId, companyId, summary: `${m.month}: ${t.employees} people, net ${t.net}` }, conn);
  });
  res.json({ data: await monthPayroll(pool, companyId, m) });
});

router.post("/:month/reopen", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const m = monthParam(req);
  await withTransaction(async (conn) => {
    const run = await findRun(conn, companyId, m, true);
    if (!run) throw conflict(`Payroll for ${monthLabel(m)} isn't finalised.`);
    await conn.query("DELETE FROM payroll_runs WHERE id = ?", [run.id]);
    await audit(req, { action: "reopen", entityType: "payroll", entityId: run.id, companyId, summary: m.month }, conn);
  });
  res.json({ data: await monthPayroll(pool, companyId, m) });
});

// ---- Payslip and export ----
router.get("/:month/payslips/:employeeId", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const m = monthParam(req);
  const p = await monthPayroll(pool, companyId, m);
  const item = p.items.find((i) => i.employee_id === Number(req.params.employeeId));
  if (!item) throw notFound("Payslip");
  const [[company]] = await pool.query(
    "SELECT name, code, color, address_line1, address_line2, city, state, country, contact_email, contact_phone FROM companies WHERE id = ?",
    [companyId]
  );
  const [[emp]] = await pool.query("SELECT joining_date, work_location, nationality FROM employees WHERE id = ? AND company_id = ?", [item.employee_id, companyId]);
  res.json({
    data: {
      month: m.month,
      status: p.status,
      finalized_at: p.finalized_at,
      company,
      employee: emp ?? {},
      item,
      adjustments: p.adjustments.filter((a) => a.employee_id === item.employee_id),
    },
  });
});

const csvCell = (v) => {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formulas
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

router.get("/:month/export.csv", async (req, res) => {
  const m = monthParam(req);
  const p = await monthPayroll(pool, Number(req.params.companyId), m);
  const cols = [
    ["Employee code", "employee_code"],
    ["Name", "full_name"],
    ["Designation", "designation"],
    ["Department", "department"],
    ["Monthly salary", "monthly_salary"],
    ["Currency", "currency"],
    ["Days employed", "employed_days"],
    ["Present", "present_days"],
    ["Paid leave", "paid_leave_days"],
    ["Sick leave", "sick_leave_days"],
    ["Absent", "absent_days"],
    ["Unpaid leave", "unpaid_leave_days"],
    ["Half days", "half_days"],
    ["Not marked", "unmarked_days"],
    ["Unpaid days", "unpaid_days"],
    ["Day rate", "day_rate"],
    ["Salary earned", "earned_salary"],
    ["Extra pay", "additions"],
    ["Deductions", "deductions"],
    ["Net pay", "net_pay"],
  ];
  const lines = [cols.map(([h]) => h).join(","), ...p.items.map((i) => cols.map(([, f]) => csvCell(i[f])).join(","))];
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="payroll-${m.month}${p.status === "draft" ? "-draft" : ""}.csv"`);
  res.send(`﻿${lines.join("\r\n")}\r\n`);
});

module.exports = router;
