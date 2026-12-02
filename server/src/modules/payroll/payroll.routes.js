// Monthly payroll. Until finalised, a month's pay is worked out live from attendance,
// salaries and that month's extra pay / deductions. Finalising saves the figures and
// locks the month's attendance; reopening throws the saved figures away again.
const express = require("express");
const { z } = require("zod");
const { pool, withTransaction, lockCompany } = require("../../db/pool");
const { validate, numericParam } = require("../../lib/validate");
const { audit } = require("../../lib/audit");
const { badRequest, conflict, notFound } = require("../../lib/errors");
const { buildPayrollWorkbook, workbookName, attachmentHeader } = require("./payrollWorkbook");
const { renderPayrollPdf, pdfName } = require("./payrollPdf");
const nepali = require("../../lib/nepaliCalendar");
const { companyCalendar, companyToday, parseMonth, monthInfo, monthEmployees, monthHolidays, monthMarks, summarise, computePay, round2 } = require("../attendance/month");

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

/** Live figures for a month that isn't finalised (days after today count as still to come). */
async function computeMonth(conn, companyId, m, today = null) {
  const [employees, holidays, marks, adjustments] = await Promise.all([
    monthEmployees(conn, companyId, m),
    monthHolidays(conn, companyId, m),
    monthMarks(conn, companyId, m),
    loadAdjustments(conn, companyId, m),
  ]);
  const holidayDates = new Set(holidays.map((h) => h.date));
  const items = employees.map((e) => {
    const own = marks.get(e.id) ?? {};
    return computePay(m, e, summarise(m, e, own, holidayDates, today), adjustments.filter((a) => a.employee_id === e.id));
  });
  return { items, adjustments };
}

async function savedItems(conn, runId) {
  const [rows] = await conn.query(`SELECT ${ITEM_FIELDS.join(", ")} FROM payroll_items WHERE run_id = ? ORDER BY full_name, employee_id`, [runId]);
  return rows.map((r) => {
    const out = { ...r };
    for (const f of NUMERIC) out[f] = Number(r[f]);
    out.salary_missing = !out.monthly_salary;
    out.upcoming_days = 0;
    out.days_so_far = out.employed_days;
    out.still_to_come = 0;
    return out;
  });
}

function moneyTotals(items) {
  const sum = (f) => round2(items.reduce((t, i) => t + i[f], 0));
  return {
    employees: items.length,
    salaries: sum("monthly_salary"),
    earned: sum("earned_salary"),
    additions: sum("additions"),
    deductions: sum("deductions"),
    // Taken off for unpaid days and part months; salary for days still to come isn't taken off.
    absence_deductions: round2(items.reduce((t, i) => t + Math.max(0, i.monthly_salary - i.earned_salary - i.still_to_come), 0)),
    still_to_come: sum("still_to_come"),
    net: sum("net_pay"),
  };
}

// Money can only be added up within one currency, so totals come per currency too (AED first).
function totals(items) {
  const currencies = [...new Set(items.map((i) => i.currency))].sort((a, b) => (a === "AED" ? -1 : b === "AED" ? 1 : a.localeCompare(b)));
  const sum = (f) => round2(items.reduce((t, i) => t + i[f], 0));
  return {
    by_currency: currencies.map((currency) => ({ currency, ...moneyTotals(items.filter((i) => i.currency === currency)) })),
    employees: items.length,
    salaries: sum("monthly_salary"),
    earned: sum("earned_salary"),
    additions: sum("additions"),
    deductions: sum("deductions"),
    // Taken off for unpaid days and part months; salary for days still to come isn't taken off.
    absence_deductions: round2(items.reduce((t, i) => t + Math.max(0, i.monthly_salary - i.earned_salary - i.still_to_come), 0)),
    still_to_come: sum("still_to_come"),
    net: sum("net_pay"),
    unmarked_days: items.reduce((t, i) => t + i.unmarked_days, 0),
    upcoming_days: items.reduce((t, i) => t + i.upcoming_days, 0),
    missing_salary: items.filter((i) => i.salary_missing).map((i) => i.full_name),
  };
}

/** "31 Dec 2026", or "30 Poush 2083" for Nepali months. */
const dayLabel = (m, date) =>
  m.calendar === "bs" ? nepali.formatBs(date) : new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

async function monthPayroll(conn, companyId, m) {
  const run = await findRun(conn, companyId, m);
  const adjustments = await loadAdjustments(conn, companyId, m);
  const today = await companyToday(conn, companyId);
  const items = run ? await savedItems(conn, run.id) : (await computeMonth(conn, companyId, m, today)).items;
  return {
    ...monthInfo(m),
    today, // in the office's time zone
    // A running month's figures are an estimate; it can be finalised from its last day.
    in_progress: !run && today >= m.start && today <= m.end,
    day_of_month: m.days.findIndex((d) => d.date === today) + 1 || null,
    days_in_month: m.days.length,
    can_finalize: !run && today >= m.end,
    finalize_from: dayLabel(m, m.end),
    status: run ? "finalized" : "draft",
    finalized_at: run?.finalized_at ?? null,
    finalized_by_name: run?.finalized_by_name ?? null,
    items,
    adjustments,
    totals: totals(items),
  };
}

/** The month in the URL, in the company's calendar (Nepali months for Nepal offices). */
const monthParam = async (req) => parseMonth(req.params.month, await companyCalendar(pool, req.params.companyId));

// List of finalised months for a year (open months aren't stored). The year is a Nepali
// year for Nepal offices, whose payroll periods hold Nepali month keys.
router.get("/", validate(z.object({ year: z.coerce.number().int().min(2000).max(2100) }), "query"), async (req, res) => {
  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(r.period, '%Y-%m') AS month, r.finalized_at, i.currency, COUNT(i.id) AS employees, COALESCE(SUM(i.net_pay), 0) AS net
     FROM payroll_runs r LEFT JOIN payroll_items i ON i.run_id = r.id
     WHERE r.company_id = ? AND YEAR(r.period) = ?
     GROUP BY r.id, i.currency ORDER BY r.period`,
    [req.params.companyId, req.valid.query.year]
  );
  // One entry per month, with net pay per currency.
  const months = new Map();
  for (const r of rows) {
    const m = months.get(r.month) ?? { month: r.month, finalized_at: r.finalized_at, employees: 0, net_by_currency: [] };
    m.employees += Number(r.employees);
    if (r.currency) m.net_by_currency.push({ currency: r.currency, net: Number(r.net) });
    months.set(r.month, m);
  }
  res.json({ data: [...months.values()] });
});

router.get("/:month", async (req, res) => {
  res.json({ data: await monthPayroll(pool, Number(req.params.companyId), await monthParam(req)) });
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
  const m = await monthParam(req);
  const body = req.valid.body;
  const row = await withTransaction(async (conn) => {
    await lockCompany(conn, companyId);
    if (await findRun(conn, companyId, m, true)) throw conflict(`Payroll for ${m.label} is finalised. Reopen it to make changes.`);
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
  const m = await monthParam(req);
  await withTransaction(async (conn) => {
    await lockCompany(conn, companyId);
    if (await findRun(conn, companyId, m, true)) throw conflict(`Payroll for ${m.label} is finalised. Reopen it to make changes.`);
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
  const m = await monthParam(req);
  // Not before the month's last day, or days still to come would be paid as worked and locked.
  const today = await companyToday(pool, companyId);
  if (m.start > today) throw badRequest(`${m.label} hasn't started yet.`);
  if (m.end > today) throw badRequest(`${m.label} isn't over yet. You can finalise it from its last day, ${dayLabel(m, m.end)}.`);

  await withTransaction(async (conn) => {
    // Lock the company row so two people can't finalise the same month at once.
    await lockCompany(conn, companyId);
    if (await findRun(conn, companyId, m)) throw conflict(`Payroll for ${m.label} is already finalised.`);
    const { items } = await computeMonth(conn, companyId, m);
    if (!items.length) throw badRequest(`Nobody was employed in ${m.label}.`);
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
  const m = await monthParam(req);
  await withTransaction(async (conn) => {
    await lockCompany(conn, companyId);
    const run = await findRun(conn, companyId, m, true);
    if (!run) throw conflict(`Payroll for ${m.label} isn't finalised.`);
    await conn.query("DELETE FROM payroll_runs WHERE id = ?", [run.id]);
    await audit(req, { action: "reopen", entityType: "payroll", entityId: run.id, companyId, summary: m.month }, conn);
  });
  res.json({ data: await monthPayroll(pool, companyId, m) });
});

// ---- Payslip and export ----
router.get("/:month/payslips/:employeeId", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const m = await monthParam(req);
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
      ...monthInfo(m),
      status: p.status,
      finalized_at: p.finalized_at,
      company,
      employee: emp ?? {},
      item,
      adjustments: p.adjustments.filter((a) => a.employee_id === item.employee_id),
    },
  });
});

// The month as a formatted Excel workbook (see payrollWorkbook.js), named
// Payroll_<Company>_<Month>_<Year>.xlsx.
router.get("/:month/export.xlsx", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const m = await monthParam(req);
  const p = await monthPayroll(pool, companyId, m);
  const [[company]] = await pool.query("SELECT name, color, country FROM companies WHERE id = ?", [companyId]);
  const buffer = await buildPayrollWorkbook({ company, m, p });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", attachmentHeader(workbookName(company, m, p.status !== "finalized")));
  res.setHeader("Cache-Control", "no-store");
  res.send(Buffer.from(buffer));
});

// The month as a printable PDF report (see payrollPdf.js), named like the Excel file.
router.get("/:month/export.pdf", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const m = await monthParam(req);
  const p = await monthPayroll(pool, companyId, m);
  const [[company]] = await pool.query(
    "SELECT name, color, country, address_line1, address_line2, city, state, contact_email, contact_phone FROM companies WHERE id = ?",
    [companyId]
  );
  const pdf = await renderPayrollPdf({ company, m, p });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", attachmentHeader(pdfName(workbookName(company, m, p.status !== "finalized"))));
  res.setHeader("Cache-Control", "no-store");
  res.send(pdf);
});

module.exports = router;
module.exports.monthPayroll = monthPayroll; // for the dashboard
