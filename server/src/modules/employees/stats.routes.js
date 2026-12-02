const express = require("express");
const { pool } = require("../../db/pool");
const { addDays, companyCalendar, companyToday, leavePeriods, monthOf, parseMonth, previousMonth } = require("../attendance/month");
const { groupHolidays } = require("../attendance/attendance.routes");
const { monthPayroll } = require("../payroll/payroll.routes");

// Loaded on first use: the notifications module loads this one's neighbours.
const unmarkedByDate = (...a) => require("../notifications/notifications.routes").unmarkedByDate(...a);

const LEAVE = ["paid_leave", "sick_leave", "unpaid_leave"];
const money = (t) => ({ currency: t.currency, net: t.net, employees: t.employees });

/** Today, leave, holidays, this month's attendance and payroll, in the office's own dates. */
async function officeSnapshot(companyId) {
  const calendar = await companyCalendar(pool, companyId);
  const today = await companyToday(pool, companyId);
  const m = parseMonth(monthOf(today, calendar), calendar);
  const prev = parseMonth(previousMonth(today, calendar), calendar);

  const [todayRows] = await pool.query(
    `SELECT a.status, COUNT(*) AS n FROM attendance a JOIN employees e ON e.id = a.employee_id
     WHERE a.company_id = ? AND a.date = ? AND e.status IN ('active','on_notice') GROUP BY a.status`,
    [companyId, today]
  );
  const t = Object.fromEntries(todayRows.map((r) => [r.status, Number(r.n)]));
  // Who is due at work today (not on a weekly off or a holiday) and how many aren't marked.
  const due = (await unmarkedByDate(pool, companyId, today, today, calendar)).get(today) ?? { working: 0, missing: 0 };

  const [monthRows] = await pool.query(
    `SELECT a.status, COUNT(*) AS n FROM attendance a WHERE a.company_id = ? AND a.date BETWEEN ? AND ? GROUP BY a.status`,
    [companyId, m.start, today < m.end ? today : m.end]
  );
  const mm = Object.fromEntries(monthRows.map((r) => [r.status, Number(r.n)]));

  const periods = await leavePeriods(pool, companyId, { from: today, to: addDays(today, 30) });
  const onLeave = periods.filter((p) => p.from <= today && p.to >= today).sort((a, b) => (a.to < b.to ? -1 : 1));
  const upcomingLeave = periods.filter((p) => p.from > today).sort((a, b) => (a.from < b.from ? -1 : 1)).slice(0, 6);

  const [holidayRows] = await pool.query("SELECT id, date, name, group_id FROM company_holidays WHERE company_id = ? AND date BETWEEN ? AND ? ORDER BY date", [
    companyId,
    addDays(today, -60),
    addDays(today, 180),
  ]);
  const holidays = groupHolidays(holidayRows)
    .filter((h) => h.end_date >= today)
    .slice(0, 4);

  const [now, last] = await Promise.all([monthPayroll(pool, companyId, m), monthPayroll(pool, companyId, prev)]);

  return {
    calendar,
    today,
    today_attendance: {
      present: t.present ?? 0,
      half_day: t.half_day ?? 0,
      absent: t.absent ?? 0,
      on_leave: LEAVE.reduce((n, k) => n + (t[k] ?? 0), 0),
      expected: due.working,
      not_marked: due.missing,
      holiday: holidayRows.find((h) => h.date === today)?.name ?? null,
    },
    on_leave: onLeave,
    upcoming_leave: upcomingLeave,
    holidays,
    month: {
      month: m.month,
      label: m.label,
      day: m.days.findIndex((d) => d.date === today) + 1 || null,
      days: m.days.length,
      present: mm.present ?? 0,
      half_day: mm.half_day ?? 0,
      absent: mm.absent ?? 0,
      leave: LEAVE.reduce((n, k) => n + (mm[k] ?? 0), 0),
      unpaid_leave: mm.unpaid_leave ?? 0,
    },
    payroll: {
      current: { month: m.month, label: m.label, in_progress: now.in_progress, status: now.status, by_currency: now.totals.by_currency.map(money), unmarked_days: now.totals.unmarked_days },
      previous: { month: prev.month, label: prev.label, status: last.status, by_currency: last.totals.by_currency.map(money) },
    },
  };
}

const router = express.Router({ mergeParams: true });

// Numbers for the company home page. Each is a single indexed query.
router.get("/", async (req, res) => {
  const companyId = Number(req.params.companyId);

  const [[counts]] = await pool.query(
    `SELECT
       SUM(status IN ('active','on_notice')) AS headcount,
       SUM(status = 'on_notice') AS on_notice,
       SUM(status = 'candidate') AS candidates,
       SUM(status IN ('active','on_notice') AND joining_date >= DATE_FORMAT(CURRENT_DATE, '%Y-%m-01') AND joining_date <= CURRENT_DATE) AS joined_this_month
     FROM employees WHERE company_id = ?`,
    [companyId]
  );

  const [upcoming] = await pool.query(
    `SELECT e.id, e.full_name, e.expected_joining_date, g.name AS designation_name
     FROM employees e LEFT JOIN designations g ON g.id = e.designation_id
     WHERE e.company_id = ? AND e.status = 'candidate' AND e.expected_joining_date >= CURRENT_DATE
     ORDER BY e.expected_joining_date ASC LIMIT 5`,
    [companyId]
  );

  const [recent] = await pool.query(
    `SELECT e.id, e.full_name, e.employee_code, e.joining_date, g.name AS designation_name
     FROM employees e LEFT JOIN designations g ON g.id = e.designation_id
     WHERE e.company_id = ? AND e.status IN ('active','on_notice') AND e.joining_date IS NOT NULL
     ORDER BY e.joining_date DESC LIMIT 5`,
    [companyId]
  );

  const [byDepartment] = await pool.query(
    `SELECT COALESCE(d.name, 'No department') AS name, COUNT(*) AS count
     FROM employees e LEFT JOIN departments d ON d.id = e.department_id
     WHERE e.company_id = ? AND e.status IN ('active','on_notice')
     GROUP BY d.id, d.name ORDER BY count DESC LIMIT 8`,
    [companyId]
  );

  // Birthdays in the next 30 days (year-agnostic).
  const [birthdays] = await pool.query(
    `SELECT id, full_name, date_of_birth,
            DATEDIFF(DATE_ADD(date_of_birth, INTERVAL (YEAR(CURRENT_DATE) - YEAR(date_of_birth)) + (DATE_FORMAT(date_of_birth, '%m%d') < DATE_FORMAT(CURRENT_DATE, '%m%d')) YEAR), CURRENT_DATE) AS in_days
     FROM employees
     WHERE company_id = ? AND status IN ('active','on_notice') AND date_of_birth IS NOT NULL
     HAVING in_days BETWEEN 0 AND 30 ORDER BY in_days LIMIT 5`,
    [companyId]
  );

  const [[assets]] = await pool.query(
    `SELECT COUNT(*) AS assigned, COUNT(DISTINCT aa.employee_id) AS holders
     FROM asset_assignments aa WHERE aa.company_id = ? AND aa.returned_on IS NULL`,
    [companyId]
  );

  const [assetTypes] = await pool.query(
    `SELECT a.type, COUNT(*) AS n FROM asset_assignments aa JOIN assets a ON a.id = aa.asset_id
     WHERE aa.company_id = ? AND aa.returned_on IS NULL GROUP BY a.type`,
    [companyId]
  );

  // Passports that have expired or expire within 60 days, for current staff.
  const [expiring] = await pool.query(
    `SELECT id, full_name, 'passport' AS document, passport_expiry AS expires_on FROM employees
     WHERE company_id = ? AND status IN ('active','on_notice') AND passport_expiry IS NOT NULL
       AND passport_expiry <= DATE_ADD(CURRENT_DATE, INTERVAL 60 DAY)
     ORDER BY passport_expiry ASC LIMIT 10`,
    [companyId]
  );

  const [leaving] = await pool.query(
    `SELECT x.id AS exit_id, e.id, e.full_name, x.last_working_day
     FROM employee_exits x JOIN employees e ON e.id = x.employee_id
     WHERE x.company_id = ? AND x.status = 'in_progress' ORDER BY x.last_working_day ASC LIMIT 5`,
    [companyId]
  );

  const n = (v) => Number(v ?? 0);
  res.json({
    data: {
      headcount: n(counts.headcount),
      on_notice: n(counts.on_notice),
      candidates: n(counts.candidates),
      joined_this_month: n(counts.joined_this_month),
      upcoming_joinings: upcoming,
      recent_joiners: recent,
      by_department: byDepartment,
      birthdays,
      assets: { assigned: n(assets.assigned), holders: n(assets.holders), by_type: Object.fromEntries(assetTypes.map((r) => [r.type, n(r.n)])) },
      expiring_documents: expiring,
      leaving,
      ...(await officeSnapshot(companyId)),
    },
  });
});

module.exports = router;
