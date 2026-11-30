// A company's month: who was employed, which days are working days, what HR marked,
// and the pay worked out from it. Shared by attendance and payroll.
const { badRequest } = require("../../lib/errors");

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DOW = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const STATUSES = ["present", "absent", "half_day", "paid_leave", "unpaid_leave", "sick_leave"];

/** Days in a pay month for the daily rate: UAE practice is monthly salary / 30. */
const RATE_DAYS = 30;

const pad = (n) => String(n).padStart(2, "0");
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

function parseMonth(month) {
  if (!MONTH.test(month || "")) throw badRequest("Use a month like 2026-11.");
  const [y, m] = month.split("-").map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const days = [];
  for (let d = 1; d <= count; d++) {
    const date = `${y}-${pad(m)}-${pad(d)}`;
    days.push({ date, dow: DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] });
  }
  return { month, period: `${month}-01`, start: days[0].date, end: days[count - 1].date, days };
}

const monthOf = (date) => date.slice(0, 7);

/**
 * Everyone who was on the payroll for at least one day of the month: active or on notice,
 * or exited with a last working day inside it. Candidates never appear.
 */
async function monthEmployees(conn, companyId, m) {
  const [rows] = await conn.query(
    `SELECT e.id, e.employee_code, e.full_name, e.status, e.joining_date, e.last_working_day,
            e.monthly_salary, e.salary_currency, e.weekly_off_override, c.weekly_off_days AS company_off,
            d.name AS department, g.name AS designation
     FROM employees e
     JOIN companies c ON c.id = e.company_id
     LEFT JOIN departments d ON d.id = e.department_id
     LEFT JOIN designations g ON g.id = e.designation_id
     WHERE e.company_id = ?
       AND e.status IN ('active','on_notice','exited')
       AND (e.joining_date IS NULL OR e.joining_date <= ?)
       AND (e.last_working_day IS NULL OR e.last_working_day >= ?)
       AND (e.status <> 'exited' OR e.last_working_day IS NOT NULL)
     ORDER BY e.full_name, e.id`,
    [companyId, m.end, m.start]
  );
  return rows.map((r) => {
    const off = (r.weekly_off_override ?? r.company_off ?? "").split(",").filter(Boolean);
    const from = r.joining_date && r.joining_date > m.start ? r.joining_date : m.start;
    const to = r.last_working_day && r.last_working_day < m.end ? r.last_working_day : m.end;
    return {
      id: r.id,
      employee_code: r.employee_code,
      full_name: r.full_name,
      status: r.status,
      department: r.department,
      designation: r.designation,
      monthly_salary: r.monthly_salary === null ? null : Number(r.monthly_salary),
      currency: r.salary_currency || "AED",
      off_days: off,
      employed_from: from,
      employed_to: to,
    };
  });
}

async function monthHolidays(conn, companyId, m) {
  const [rows] = await conn.query("SELECT id, date, name FROM company_holidays WHERE company_id = ? AND date BETWEEN ? AND ? ORDER BY date", [
    companyId,
    m.start,
    m.end,
  ]);
  return rows;
}

async function monthMarks(conn, companyId, m) {
  const [rows] = await conn.query("SELECT employee_id, date, status, note FROM attendance WHERE company_id = ? AND date BETWEEN ? AND ?", [
    companyId,
    m.start,
    m.end,
  ]);
  const byEmployee = new Map();
  for (const r of rows) {
    if (!byEmployee.has(r.employee_id)) byEmployee.set(r.employee_id, {});
    byEmployee.get(r.employee_id)[r.date] = { status: r.status, note: r.note };
  }
  return byEmployee;
}

/** Count one person's month. Marks on days they weren't employed are ignored. */
function summarise(m, emp, marks = {}, holidayDates = new Set()) {
  const s = { present: 0, absent: 0, half_day: 0, paid_leave: 0, unpaid_leave: 0, sick_leave: 0, week_off: 0, holiday: 0, unmarked: 0, employed_days: 0 };
  for (const { date, dow } of m.days) {
    if (date < emp.employed_from || date > emp.employed_to) continue;
    s.employed_days++;
    const mark = marks[date];
    if (mark) s[mark.status]++;
    else if (holidayDates.has(date)) s.holiday++;
    else if (emp.off_days.includes(dow)) s.week_off++;
    else s.unmarked++;
  }
  return s;
}

/**
 * Pay for the month. A full month earns the monthly salary; a part month (joined or left
 * during it) earns salary / 30 per employed day, never more than the monthly salary.
 * Absent and unpaid-leave days, and half of each half day, are taken off at salary / 30.
 * Unmarked working days are paid (HR is warned about them before finalising).
 */
function computePay(m, emp, s, adjustments = []) {
  const salary = emp.monthly_salary ?? 0;
  const dayRate = salary / RATE_DAYS;
  const daysInMonth = m.days.length;
  const base = s.employed_days >= daysInMonth ? salary : Math.min(salary, dayRate * s.employed_days);
  const unpaidDays = s.absent + s.unpaid_leave + s.half_day * 0.5;
  const earned = Math.max(0, base - dayRate * unpaidDays);
  const additions = adjustments.filter((a) => a.kind === "addition").reduce((t, a) => t + Number(a.amount), 0);
  const deductions = adjustments.filter((a) => a.kind === "deduction").reduce((t, a) => t + Number(a.amount), 0);
  return {
    employee_id: emp.id,
    employee_code: emp.employee_code,
    full_name: emp.full_name,
    designation: emp.designation,
    department: emp.department,
    monthly_salary: round2(salary),
    salary_missing: emp.monthly_salary === null || emp.monthly_salary === 0,
    currency: emp.currency,
    days_in_month: daysInMonth,
    employed_days: s.employed_days,
    present_days: s.present,
    paid_leave_days: s.paid_leave,
    sick_leave_days: s.sick_leave,
    absent_days: s.absent,
    unpaid_leave_days: s.unpaid_leave,
    half_days: s.half_day,
    week_off_days: s.week_off,
    holiday_days: s.holiday,
    unmarked_days: s.unmarked,
    unpaid_days: unpaidDays,
    day_rate: round2(dayRate),
    earned_salary: round2(earned),
    additions: round2(additions),
    deductions: round2(deductions),
    net_pay: round2(earned + additions - deductions),
  };
}

module.exports = { MONTH, STATUSES, RATE_DAYS, parseMonth, monthOf, monthEmployees, monthHolidays, monthMarks, summarise, computePay, round2 };
