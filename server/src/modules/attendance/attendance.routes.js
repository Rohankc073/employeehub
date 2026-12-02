// Attendance: HR marks each person each day of a month. A month is locked once its
// payroll is finalised.
const express = require("express");
const { z } = require("zod");
const { pool, withTransaction, lockCompany } = require("../../db/pool");
const { validate, numericParam } = require("../../lib/validate");
const { audit } = require("../../lib/audit");
const { badRequest, conflict, notFound } = require("../../lib/errors");
const { STATUSES, LEAVE_STATUSES, leavePeriods, addDays, companyCalendar, companyToday, parseMonth, monthOf, monthInfo, monthEmployees, monthHolidays, monthMarks, summarise } = require("./month");
const nepali = require("../../lib/nepaliCalendar");

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** "12 Oct 2026", or "26 Ashwin 2083" for Nepal offices, for messages. */
const niceDate = (date, calendar) =>
  calendar === "bs" ? nepali.formatBs(date) : new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

async function lockedMonths(conn, companyId, months) {
  if (!months.length) return new Set();
  const [rows] = await conn.query("SELECT DATE_FORMAT(period, '%Y-%m') AS m FROM payroll_runs WHERE company_id = ? AND period IN (?)", [
    companyId,
    months.map((m) => `${m}-01`),
  ]);
  return new Set(rows.map((r) => r.m));
}

async function assertUnlocked(conn, companyId, months, calendar) {
  const locked = await lockedMonths(conn, companyId, [...new Set(months)]);
  if (locked.size) {
    const { label } = parseMonth([...locked][0], calendar);
    throw conflict(`Payroll for ${label} is finalised, so its attendance is locked. Reopen the payroll to change it.`);
  }
}

// ---- Attendance grid ----
const attendance = express.Router({ mergeParams: true });

attendance.get("/", validate(z.object({ month: z.string() }), "query"), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const m = parseMonth(req.valid.query.month, await companyCalendar(pool, companyId));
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
      ...monthInfo(m),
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
  const calendar = await companyCalendar(pool, companyId);
  const months = [...new Set(entries.map((e) => monthOf(e.date, calendar)))];
  if (months.length > 2) throw badRequest("Save one month at a time.");

  const saved = await withTransaction(async (conn) => {
    await lockCompany(conn, companyId);
    await assertUnlocked(conn, companyId, months, calendar);

    // Who may be marked, and for which days.
    const ranges = new Map();
    for (const month of months) {
      for (const e of await monthEmployees(conn, companyId, parseMonth(month, calendar))) {
        const r = ranges.get(e.id) ?? { name: e.full_name, spans: [] };
        r.spans.push([e.employed_from, e.employed_to]);
        ranges.set(e.id, r);
      }
    }
    // Present, absent and half day are for days that have happened; leave can be planned ahead.
    const today = await companyToday(conn, companyId);
    const ahead = entries.find((e) => e.date > today && ["present", "absent", "half_day"].includes(e.status));
    if (ahead) throw badRequest(`${niceDate(ahead.date, await companyCalendar(conn, companyId))} hasn't happened yet. Only leave can be marked ahead of time.`);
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

// ---- Fill past days ----
// For days before the company started using the app: every working day nobody marked
// becomes Present in one go. Weekly offs, holidays, days someone wasn't employed and days
// already marked are left alone, and so are months whose payroll is finalised.
const MAX_FILL_DAYS = 366;
const fillRange = z.object({
  from: z.string().regex(DATE, "Pick the first day.").optional(),
  to: z.string().regex(DATE, "Pick the last day.").optional(),
});

/** The range to fill: given, or from the earliest joining date (at most a year back) to yesterday. */
async function fillDates(conn, companyId, { from, to }) {
  const today = await companyToday(conn, companyId);
  to ??= addDays(today, -1);
  if (!from) {
    const [[r]] = await conn.query(
      "SELECT MIN(joining_date) AS d FROM employees WHERE company_id = ? AND status IN ('active','on_notice','exited') AND joining_date IS NOT NULL",
      [companyId]
    );
    const yearBack = addDays(to, -(MAX_FILL_DAYS - 1));
    from = r?.d && r.d > yearBack ? r.d : yearBack;
    if (from > to) from = to;
  }
  if (to > today) throw badRequest("Days that haven't happened yet can't be marked.");
  if (from > to) throw badRequest("The first day must be on or before the last day.");
  if ((Date.parse(to) - Date.parse(from)) / 86400000 + 1 > MAX_FILL_DAYS) throw badRequest("Fill up to a year at a time.");
  return { from, to };
}

/** Every unmarked working day in [from, to], per month; finalised months are only counted. */
async function planFill(conn, companyId, from, to) {
  const calendar = await companyCalendar(conn, companyId);
  const months = [];
  for (let key = monthOf(from, calendar); ; ) {
    const m = parseMonth(key, calendar);
    months.push(m);
    if (m.end >= to) break;
    key = monthOf(addDays(m.end, 1), calendar);
  }
  const locked = await lockedMonths(conn, companyId, months.map((m) => m.month));
  const entries = [];
  const people = new Set();
  const skipped = { days: 0, months: [] };
  for (const m of months) {
    const [employees, holidays, marks] = await Promise.all([monthEmployees(conn, companyId, m), monthHolidays(conn, companyId, m), monthMarks(conn, companyId, m)]);
    const holidayDates = new Set(holidays.map((h) => h.date));
    let lockedDays = 0;
    for (const e of employees) {
      const own = marks.get(e.id) ?? {};
      for (const { date, dow } of m.days) {
        if (date < from || date > to || date < e.employed_from || date > e.employed_to) continue;
        if (own[date] || holidayDates.has(date) || e.off_days.includes(dow)) continue;
        if (locked.has(m.month)) lockedDays++;
        else {
          entries.push([e.id, date]);
          people.add(e.id);
        }
      }
    }
    if (lockedDays) {
      skipped.days += lockedDays;
      skipped.months.push(m.label);
    }
  }
  return { entries, people: people.size, skipped };
}

// What a fill would do (nothing is saved).
attendance.get("/fill", validate(fillRange, "query"), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const { from, to } = await fillDates(pool, companyId, req.valid.query);
  const plan = await planFill(pool, companyId, from, to);
  res.json({ data: { from, to, days: plan.entries.length, people: plan.people, skipped: plan.skipped } });
});

attendance.post("/fill", validate(fillRange.required()), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const { from, to } = await fillDates(pool, companyId, req.valid.body);
  const result = await withTransaction(async (conn) => {
    await lockCompany(conn, companyId);
    const plan = await planFill(conn, companyId, from, to);
    for (let i = 0; i < plan.entries.length; i += 2000) {
      // A day someone marked meanwhile keeps its mark.
      await conn.query(
        "INSERT INTO attendance (company_id, employee_id, date, status, updated_by) VALUES ? ON DUPLICATE KEY UPDATE id = id",
        [plan.entries.slice(i, i + 2000).map(([employeeId, date]) => [companyId, employeeId, date, "present", req.user.id])]
      );
    }
    if (plan.entries.length) {
      await audit(
        req,
        { action: "fill_present", entityType: "attendance", companyId, summary: `${plan.entries.length} unmarked days marked present, ${from} to ${to}` },
        conn
      );
    }
    return { from, to, filled: plan.entries.length, people: plan.people, skipped: plan.skipped };
  });
  res.json({ data: result });
});

// ---- Leave for a period ----
// One person away for a while (e.g. a month): every working day in the range gets the
// chosen leave, and days already marked are changed to it. Weekly offs and company holidays
// inside paid or sick leave stay paid days off; inside unpaid leave they are unpaid too
// (someone away for the month isn't paid for the Sundays in it), so they get marked as
// unpaid leave as well. Months whose payroll is finalised are left alone.
const LEAVES = ["paid_leave", "sick_leave", "unpaid_leave"];
const LEAVE_LABEL = { paid_leave: "paid leave", sick_leave: "sick leave", unpaid_leave: "unpaid leave" };
const MAX_LEAVE_DAYS = 366;
const leaveRange = z
  .object({
    employee_id: z.coerce.number().int().positive("Pick the person."),
    from: z.string().regex(DATE, "Pick the first day."),
    to: z.string().regex(DATE, "Pick the last day."),
  })
  .refine((b) => b.from <= b.to, { path: ["to"], message: "The last day must be on or after the first day." })
  .refine((b) => (Date.parse(b.to) - Date.parse(b.from)) / 86400000 + 1 <= MAX_LEAVE_DAYS, { path: ["to"], message: "Up to a year at a time." });
const leaveBody = leaveRange.and(
  z.object({
    status: z.enum(LEAVES, { error: "Choose paid, sick or unpaid leave." }),
    note: z
      .string()
      .trim()
      .max(255)
      .nullish()
      .transform((v) => v || null),
  })
);

/** The working days in [from, to] for one person, and what's already marked on them. */
async function planLeave(conn, companyId, employeeId, from, to, status = null) {
  const [[person]] = await conn.query("SELECT id, full_name FROM employees WHERE id = ? AND company_id = ?", [employeeId, companyId]);
  if (!person) throw notFound("Employee");
  const calendar = await companyCalendar(conn, companyId);
  const months = [];
  for (let key = monthOf(from, calendar); ; ) {
    const m = parseMonth(key, calendar);
    months.push(m);
    if (m.end >= to) break;
    key = monthOf(addDays(m.end, 1), calendar);
  }
  const locked = await lockedMonths(conn, companyId, months.map((m) => m.month));
  const unpaid = status === "unpaid_leave";
  // dates: days to set; clear: off days left marked unpaid by an earlier unpaid period.
  const plan = { name: person.full_name, dates: [], clear: [], changed: 0, already: 0, off: 0, off_unpaid: 0, not_employed: 0, skipped: { days: 0, months: [] } };
  for (const m of months) {
    const [employees, holidayRows, marks] = await Promise.all([monthEmployees(conn, companyId, m), monthHolidays(conn, companyId, m), monthMarks(conn, companyId, m)]);
    const e = employees.find((x) => x.id === employeeId);
    const holidayDates = new Set(holidayRows.map((h) => h.date));
    const own = (e && marks.get(e.id)) || {};
    let lockedDays = 0;
    for (const { date, dow } of m.days) {
      if (date < from || date > to) continue;
      if (!e || date < e.employed_from || date > e.employed_to) {
        plan.not_employed++;
        continue;
      }
      const offDay = holidayDates.has(date) || e.off_days.includes(dow);
      if (locked.has(m.month)) {
        if (!offDay || unpaid) lockedDays++;
        continue;
      }
      const mark = own[date]?.status;
      if (offDay && !unpaid) {
        plan.off++;
        if (status && mark === "unpaid_leave") plan.clear.push(date); // back to a paid day off
        continue;
      }
      if (offDay) plan.off_unpaid++;
      if (mark && mark === status) plan.already++;
      else {
        if (mark) plan.changed++;
        plan.dates.push(date);
      }
    }
    if (lockedDays) {
      plan.skipped.days += lockedDays;
      plan.skipped.months.push(m.label);
    }
  }
  return plan;
}

const leaveSummary = (from, to, p) => ({
  from,
  to,
  name: p.name,
  days: p.dates.length,
  off_unpaid: p.off_unpaid,
  restored: p.clear.length,
  changed: p.changed,
  already: p.already,
  off: p.off,
  not_employed: p.not_employed,
  skipped: p.skipped,
});

// A person's leave as periods: recent, current and coming up (or any range).
attendance.get(
  "/leave/periods",
  validate(
    z.object({
      employee_id: z.coerce.number().int().positive().optional(),
      from: z.string().regex(DATE).optional(),
      to: z.string().regex(DATE).optional(),
    }),
    "query"
  ),
  async (req, res) => {
    const companyId = Number(req.params.companyId);
    const today = await companyToday(pool, companyId);
    const { employee_id, from = addDays(today, -60), to = addDays(today, 366) } = req.valid.query;
    const periods = await leavePeriods(pool, companyId, { from, to, employeeId: employee_id ?? null });
    res.json({ data: { today, periods } });
  }
);

// Cancel leave: the leave marks for one person between two dates are cleared (those days
// go back to not marked), except in months whose payroll is finalised.
attendance.post("/leave/cancel", validate(leaveRange), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const { employee_id, from, to } = req.valid.body;
  const result = await withTransaction(async (conn) => {
    await lockCompany(conn, companyId);
    const [[person]] = await conn.query("SELECT full_name FROM employees WHERE id = ? AND company_id = ?", [employee_id, companyId]);
    if (!person) throw notFound("Employee");
    const calendar = await companyCalendar(conn, companyId);
    const [rows] = await conn.query("SELECT date FROM attendance WHERE company_id = ? AND employee_id = ? AND date BETWEEN ? AND ? AND status IN (?)", [
      companyId,
      employee_id,
      from,
      to,
      LEAVE_STATUSES,
    ]);
    const locked = await lockedMonths(conn, companyId, [...new Set(rows.map((r) => monthOf(r.date, calendar)))]);
    const dates = rows.map((r) => r.date).filter((d) => !locked.has(monthOf(d, calendar)));
    if (!dates.length) throw badRequest(rows.length ? "That leave is in a month whose payroll is finalised. Unlock the month first." : "There's no leave to cancel on those days.");
    await conn.query("DELETE FROM attendance WHERE company_id = ? AND employee_id = ? AND date IN (?)", [companyId, employee_id, dates]);
    await audit(
      req,
      { action: "cancel_leave", entityType: "attendance", entityId: employee_id, companyId, summary: `${person.full_name}: leave cancelled on ${dates.length} ${dates.length === 1 ? "day" : "days"}, ${from} to ${to}` },
      conn
    );
    return { cancelled: dates.length, kept: rows.length - dates.length };
  });
  res.json({ data: result });
});

// What a leave would do (nothing is saved).
attendance.get("/leave", validate(leaveRange.and(z.object({ status: z.enum(LEAVES).optional() })), "query"), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const { employee_id, from, to, status } = req.valid.query;
  const plan = await planLeave(pool, companyId, employee_id, from, to, status ?? null);
  res.json({ data: leaveSummary(from, to, plan) });
});

attendance.post("/leave", validate(leaveBody), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const { employee_id, from, to, status, note } = req.valid.body;
  const result = await withTransaction(async (conn) => {
    await lockCompany(conn, companyId);
    const plan = await planLeave(conn, companyId, employee_id, from, to, status);
    if (!plan.dates.length && !plan.already && !plan.clear.length) {
      throw badRequest(plan.skipped.days ? `Those days are in ${plan.skipped.months.join(", ")}, whose payroll is finalised.` : `${plan.name} has no working days to mark between those dates.`);
    }
    if (plan.clear.length) {
      await conn.query("DELETE FROM attendance WHERE company_id = ? AND employee_id = ? AND date IN (?)", [companyId, employee_id, plan.clear]);
    }
    if (plan.dates.length) {
      await conn.query(
        `INSERT INTO attendance (company_id, employee_id, date, status, note, updated_by) VALUES ?
         ON DUPLICATE KEY UPDATE status = VALUES(status), note = VALUES(note), updated_by = VALUES(updated_by)`,
        [plan.dates.map((d) => [companyId, employee_id, d, status, note, req.user.id])]
      );
      await audit(
        req,
        {
          action: "leave_period",
          entityType: "attendance",
          entityId: employee_id,
          companyId,
          summary: `${plan.name}: ${plan.dates.length} ${plan.dates.length === 1 ? "day" : "days"} of ${LEAVE_LABEL[status]}, ${from} to ${to}`,
        },
        conn
      );
    }
    return { ...leaveSummary(from, to, plan), status };
  });
  res.json({ data: result });
});

// ---- Holidays ----
// A holiday is one day or a run of days (e.g. Dashain). Each day is its own row; the days
// of one holiday share a group_id, so they are listed as one line and removed together.
const holidays = express.Router({ mergeParams: true });
holidays.param("holidayId", numericParam);
const MAX_HOLIDAY_DAYS = 60;

const daysBetween = (from, to) => {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};

/** Rows to holidays: { id, date, end_date, days, name }, one per holiday. */
function groupHolidays(rows) {
  const byKey = new Map();
  for (const r of rows) {
    const key = r.group_id ?? r.id;
    const h = byKey.get(key);
    if (!h) byKey.set(key, { id: key, date: r.date, end_date: r.date, days: 1, name: r.name });
    else {
      if (r.date < h.date) h.date = r.date;
      if (r.date > h.end_date) h.end_date = r.date;
      h.days++;
    }
  }
  return [...byKey.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

// A year of holidays: a Nepali year (Baisakh to Chaitra) for Nepal offices. A holiday that
// runs over the year's start or end is listed whole.
holidays.get("/", validate(z.object({ year: z.coerce.number().int().min(2000).max(2100) }), "query"), async (req, res) => {
  const { year } = req.valid.query;
  let from = `${year}-01-01`;
  let to = `${year}-12-31`;
  if ((await companyCalendar(pool, req.params.companyId)) === "bs") {
    from = nepali.toAd(year, 1, 1);
    to = nepali.toAd(year, 12, nepali.daysInMonth(year, 12) ?? 1);
    if (!from || !to) return res.json({ data: [] });
  }
  const [rows] = await pool.query("SELECT id, date, name, group_id FROM company_holidays WHERE company_id = ? AND date BETWEEN ? AND ? ORDER BY date", [
    req.params.companyId,
    addDays(from, -MAX_HOLIDAY_DAYS),
    addDays(to, MAX_HOLIDAY_DAYS),
  ]);
  res.json({ data: groupHolidays(rows).filter((h) => h.end_date >= from && h.date <= to) });
});

holidays.post(
  "/",
  validate(
    z
      .object({
        date: z.string().regex(DATE, "Pick the date."),
        end_date: z
          .string()
          .regex(DATE, "Pick the last day.")
          .nullish()
          .or(z.literal("").transform(() => null)),
        name: z.string().trim().min(2, "Name the holiday.").max(120),
      })
      .refine((b) => !b.end_date || b.end_date >= b.date, { path: ["end_date"], message: "The last day must be on or after the first day." })
  ),
  async (req, res) => {
    const companyId = Number(req.params.companyId);
    const { date, name } = req.valid.body;
    const endDate = req.valid.body.end_date || date;
    const dates = daysBetween(date, endDate);
    if (dates.length > MAX_HOLIDAY_DAYS) throw badRequest(`A holiday can be up to ${MAX_HOLIDAY_DAYS} days. Add longer breaks in parts.`);
    const id = await withTransaction(async (conn) => {
      await lockCompany(conn, companyId);
      const calendar = await companyCalendar(conn, companyId);
      await assertUnlocked(conn, companyId, [...new Set(dates.map((d) => monthOf(d, calendar)))], calendar);
      const [dups] = await conn.query("SELECT date, name FROM company_holidays WHERE company_id = ? AND date BETWEEN ? AND ? ORDER BY date", [companyId, date, endDate]);
      if (dups.length) {
        throw conflict(
          dates.length === 1
            ? `${niceDate(date, calendar)} is already a holiday (${dups[0].name}).`
            : `${niceDate(dups[0].date, calendar)} is already a holiday (${dups[0].name}). Pick days that aren't holidays yet.`
        );
      }
      const [r] = await conn.query("INSERT INTO company_holidays SET ?", [{ company_id: companyId, date, name, created_by: req.user.id }]);
      if (dates.length > 1) {
        await conn.query("UPDATE company_holidays SET group_id = ? WHERE id = ?", [r.insertId, r.insertId]);
        await conn.query("INSERT INTO company_holidays (company_id, date, name, group_id, created_by) VALUES ?", [
          dates.slice(1).map((d) => [companyId, d, name, r.insertId, req.user.id]),
        ]);
      }
      await audit(
        req,
        { action: "create", entityType: "holiday", entityId: r.insertId, companyId, summary: dates.length === 1 ? `${name} (${date})` : `${name} (${date} to ${endDate}, ${dates.length} days)` },
        conn
      );
      return r.insertId;
    });
    res.status(201).json({ data: { id, date, end_date: endDate, days: dates.length, name } });
  }
);

// Removes the whole holiday (every day of it).
holidays.delete("/:holidayId", async (req, res) => {
  const companyId = Number(req.params.companyId);
  await withTransaction(async (conn) => {
    await lockCompany(conn, companyId);
    const [[h]] = await conn.query("SELECT id, date, name, group_id FROM company_holidays WHERE id = ? AND company_id = ?", [req.params.holidayId, companyId]);
    if (!h) throw notFound("Holiday");
    const [days] = h.group_id
      ? await conn.query("SELECT id, date FROM company_holidays WHERE company_id = ? AND group_id = ? ORDER BY date", [companyId, h.group_id])
      : [[{ id: h.id, date: h.date }]];
    const calendar = await companyCalendar(conn, companyId);
    await assertUnlocked(conn, companyId, [...new Set(days.map((d) => monthOf(d.date, calendar)))], calendar);
    await conn.query("DELETE FROM company_holidays WHERE company_id = ? AND id IN (?)", [companyId, days.map((d) => d.id)]);
    const first = days[0].date;
    const last = days.at(-1).date;
    await audit(req, { action: "delete", entityType: "holiday", entityId: h.id, companyId, summary: first === last ? `${h.name} (${first})` : `${h.name} (${first} to ${last})` }, conn);
  });
  res.status(204).end();
});

module.exports = { attendance, holidays, lockedMonths, groupHolidays };
