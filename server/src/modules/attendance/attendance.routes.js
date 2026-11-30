// Attendance: HR marks each person each day of a month. A month is locked once its
// payroll is finalised.
const express = require("express");
const { z } = require("zod");
const { pool, withTransaction } = require("../../db/pool");
const { validate, numericParam } = require("../../lib/validate");
const { audit } = require("../../lib/audit");
const { badRequest, conflict, notFound } = require("../../lib/errors");
const { STATUSES, parseMonth, monthOf, monthEmployees, monthHolidays, monthMarks, summarise } = require("./month");

const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function lockedMonths(conn, companyId, months) {
  if (!months.length) return new Set();
  const [rows] = await conn.query("SELECT DATE_FORMAT(period, '%Y-%m') AS m FROM payroll_runs WHERE company_id = ? AND period IN (?)", [
    companyId,
    months.map((m) => `${m}-01`),
  ]);
  return new Set(rows.map((r) => r.m));
}

async function assertUnlocked(conn, companyId, months) {
  const locked = await lockedMonths(conn, companyId, [...new Set(months)]);
  if (locked.size) {
    const m = parseMonth([...locked][0]);
    const label = new Date(`${m.period}T00:00:00Z`).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
    throw conflict(`Payroll for ${label} is finalised, so its attendance is locked. Reopen the payroll to change it.`);
  }
}

// ---- Attendance grid ----
const attendance = express.Router({ mergeParams: true });

attendance.get("/", validate(z.object({ month: z.string() }), "query"), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const m = parseMonth(req.valid.query.month);
  const [employees, holidays, marks, locked] = await Promise.all([
    monthEmployees(pool, companyId, m),
    monthHolidays(pool, companyId, m),
    monthMarks(pool, companyId, m),
    lockedMonths(pool, companyId, [m.month]),
  ]);
  const holidayDates = new Set(holidays.map((h) => h.date));
  const byDate = Object.fromEntries(holidays.map((h) => [h.date, h.name]));
  res.json({
    data: {
      month: m.month,
      locked: locked.has(m.month),
      days: m.days.map((d) => ({ ...d, holiday: byDate[d.date] ?? null })),
      employees: employees.map((e) => {
        const own = marks.get(e.id) ?? {};
        return { ...e, monthly_salary: undefined, marks: own, summary: summarise(m, e, own, holidayDates) };
      }),
    },
  });
});

const entrySchema = z.object({
  employee_id: z.coerce.number().int().positive(),
  date: z.string().regex(DATE, "Use a date like 2026-11-03."),
  status: z.enum(STATUSES).nullable(), // null clears the day
  note: z
    .string()
    .trim()
    .max(255)
    .nullish()
    .transform((v) => v || null),
});

/** Set (or clear) many days at once. Everything is checked before anything is saved. */
attendance.put("/", validate(z.object({ entries: z.array(entrySchema).min(1).max(5000) })), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const entries = req.valid.body.entries;
  const months = [...new Set(entries.map((e) => monthOf(e.date)))];
  if (months.length > 2) throw badRequest("Save one month at a time.");

  const saved = await withTransaction(async (conn) => {
    await assertUnlocked(conn, companyId, months);

    // Who may be marked, and for which days.
    const ranges = new Map();
    for (const month of months) {
      for (const e of await monthEmployees(conn, companyId, parseMonth(month))) {
        const r = ranges.get(e.id) ?? { name: e.full_name, spans: [] };
        r.spans.push([e.employed_from, e.employed_to]);
        ranges.set(e.id, r);
      }
    }
    for (const e of entries) {
      const r = ranges.get(e.employee_id);
      if (!r) throw badRequest("One of these people isn't an employee of this company for that month.");
      if (!r.spans.some(([from, to]) => e.date >= from && e.date <= to)) {
        throw badRequest(`${r.name} wasn't employed on ${e.date}.`);
      }
    }

    const set = entries.filter((e) => e.status);
    const clear = entries.filter((e) => !e.status);
    if (set.length) {
      await conn.query(
        `INSERT INTO attendance (company_id, employee_id, date, status, note, updated_by) VALUES ?
         ON DUPLICATE KEY UPDATE status = VALUES(status), note = VALUES(note), updated_by = VALUES(updated_by)`,
        [set.map((e) => [companyId, e.employee_id, e.date, e.status, e.note, req.user.id])]
      );
    }
    for (const e of clear) {
      await conn.query("DELETE FROM attendance WHERE company_id = ? AND employee_id = ? AND date = ?", [companyId, e.employee_id, e.date]);
    }
    await audit(
      req,
      {
        action: "update",
        entityType: "attendance",
        companyId,
        summary: `${entries.length} day${entries.length === 1 ? "" : "s"} in ${months.join(", ")}`,
        changes: entries.length <= 50 ? { entries: entries.map((e) => [e.employee_id, e.date, e.status]) } : null,
      },
      conn
    );
    return entries.length;
  });

  res.json({ data: { saved } });
});

// ---- Holidays ----
const holidays = express.Router({ mergeParams: true });
holidays.param("holidayId", numericParam);

holidays.get("/", validate(z.object({ year: z.coerce.number().int().min(2000).max(2100) }), "query"), async (req, res) => {
  const [rows] = await pool.query("SELECT id, date, name FROM company_holidays WHERE company_id = ? AND YEAR(date) = ? ORDER BY date", [
    req.params.companyId,
    req.valid.query.year,
  ]);
  res.json({ data: rows });
});

holidays.post(
  "/",
  validate(
    z.object({
      date: z.string().regex(DATE, "Pick the date."),
      name: z.string().trim().min(2, "Name the holiday.").max(120),
    })
  ),
  async (req, res) => {
    const companyId = Number(req.params.companyId);
    const { date, name } = req.valid.body;
    await assertUnlocked(pool, companyId, [monthOf(date)]);
    const [[dup]] = await pool.query("SELECT name FROM company_holidays WHERE company_id = ? AND date = ?", [companyId, date]);
    if (dup) throw conflict(`${date} is already a holiday (${dup.name}).`);
    const [r] = await pool.query("INSERT INTO company_holidays SET ?", [{ company_id: companyId, date, name, created_by: req.user.id }]);
    await audit(req, { action: "create", entityType: "holiday", entityId: r.insertId, companyId, summary: `${name} (${date})` });
    res.status(201).json({ data: { id: r.insertId, date, name } });
  }
);

holidays.delete("/:holidayId", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const [[h]] = await pool.query("SELECT id, date, name FROM company_holidays WHERE id = ? AND company_id = ?", [req.params.holidayId, companyId]);
  if (!h) throw notFound("Holiday");
  await assertUnlocked(pool, companyId, [monthOf(h.date)]);
  await pool.query("DELETE FROM company_holidays WHERE id = ?", [h.id]);
  await audit(req, { action: "delete", entityType: "holiday", entityId: h.id, companyId, summary: `${h.name} (${h.date})` });
  res.status(204).end();
});

module.exports = { attendance, holidays, lockedMonths };
