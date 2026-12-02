// A company's month: who was employed, which days are working days, what HR marked,
// and the pay worked out from it. Shared by attendance and payroll.
//
// Months follow the office's calendar. Most offices use ordinary months ("2026-11").
// Nepal offices use Nepali (Bikram Sambat) months ("2082-08" is Mangsir 2082, 17 Nov –
// 15 Dec 2025), paid on the 1st of the next Nepali month. Either way a month is a run of
// ordinary dates, so attendance is stored the same; payroll rows keep the month key in
// their period column ("2082-08-01"), which is why a company can't switch calendars once
// it has payroll (see companies.routes.js).
const { badRequest } = require("../../lib/errors");
const { officeOf, localNow } = require("../../lib/offices");
const nepali = require("../../lib/nepaliCalendar");

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DOW = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const STATUSES = ["present", "absent", "half_day", "paid_leave", "unpaid_leave", "sick_leave"];

/** Days in a pay month for the daily rate in ordinary months: UAE practice is monthly salary / 30. */
const RATE_DAYS = 30;

const pad = (n) => String(n).padStart(2, "0");
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "ad" (ordinary months) or "bs" (Nepali months) for a company's country. */
const calendarOf = (country) => officeOf(country).calendar;

async function companyCalendar(conn, companyId) {
  const [[c]] = await conn.query("SELECT country FROM companies WHERE id = ?", [companyId]);
  return calendarOf(c?.country);
}

/** Today's date where the company's office is (attendance and payroll go by the office's day). */
async function companyToday(conn, companyId, now = new Date()) {
  const [[c]] = await conn.query("SELECT country FROM companies WHERE id = ?", [companyId]);
  return localNow(officeOf(c?.country).timeZone, now).date;
}

const outOfRange = () => badRequest(`Nepali dates are only available from ${nepali.FIRST_YEAR} to ${nepali.LAST_YEAR} BS.`);

/**
 * A month by its key, in the company's calendar: its dates, a label ("November 2026" or
 * "Mangsir 2082"), how many days a day's pay is worked out from, and (Nepali months) the
 * pay date, the 1st of the next month.
 */
function parseMonth(month, calendar = "ad") {
  if (!MONTH.test(month || "")) throw badRequest(calendar === "bs" ? "Use a Nepali month like 2082-08." : "Use a month like 2026-11.");
  const [y, mo] = month.split("-").map(Number);
  let start, count, label, rateDays, payDate;
  if (calendar === "bs") {
    start = nepali.toAd(y, mo, 1);
    if (!start) throw outOfRange();
    count = nepali.daysInMonth(y, mo);
    label = `${nepali.MONTHS[mo - 1]} ${y}`;
    rateDays = count;
    payDate = mo === 12 ? nepali.toAd(y + 1, 1, 1) : nepali.toAd(y, mo + 1, 1);
  } else {
    start = `${month}-01`;
    count = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    label = new Date(`${start}T00:00:00Z`).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
    rateDays = RATE_DAYS;
    payDate = null;
  }
  const days = [];
  for (let i = 0; i < count; i++) {
    const date = addDays(start, i);
    const day = { date, dow: DOW[new Date(`${date}T00:00:00Z`).getUTCDay()] };
    if (calendar === "bs") day.bs_day = i + 1;
    days.push(day);
  }
  return { month, calendar, label, period: `${month}-01`, start, end: days[count - 1].date, days, rate_days: rateDays, pay_date: payDate };
}

/** The month key a date falls in, in the given calendar. */
function monthOf(date, calendar = "ad") {
  if (calendar !== "bs") return date.slice(0, 7);
  const key = nepali.monthKeyOf(date);
  if (!key) throw outOfRange();
  return key;
}

/** The month before the one a date falls in. */
const previousMonth = (date, calendar = "ad") => monthOf(addDays(parseMonth(monthOf(date, calendar), calendar).start, -1), calendar);

/** What the app shows about a month (sent with attendance and payroll). */
const monthInfo = (m) => ({ month: m.month, calendar: m.calendar, label: m.label, start: m.start, end: m.end, rate_days: m.rate_days, pay_date: m.pay_date });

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

/**
 * Count one person's month. Marks on days they weren't employed are ignored. Given today's
 * date (a month still running), employed days after today are "upcoming": they haven't
 * happened yet, so they aren't counted (or paid) until they come, even if leave is planned.
 */
function summarise(m, emp, marks = {}, holidayDates = new Set(), today = null) {
  const s = { present: 0, absent: 0, half_day: 0, paid_leave: 0, unpaid_leave: 0, sick_leave: 0, week_off: 0, holiday: 0, unmarked: 0, upcoming: 0, employed_days: 0 };
  for (const { date, dow } of m.days) {
    if (date < emp.employed_from || date > emp.employed_to) continue;
    s.employed_days++;
    if (today && date > today) {
      s.upcoming++;
      continue;
    }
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
 * during it) earns a day's pay per employed day, never more than the monthly salary.
 * Absent and unpaid-leave days, and half of each half day, are taken off at a day's pay.
 * A day's pay is salary / 30 in ordinary months, and salary / the month's length (29–32)
 * in Nepali months. Unmarked working days are paid (HR is warned about them before finalising).
 * In a running month only the days so far count, so pay is what has been earned up to today.
 */
function computePay(m, emp, s, adjustments = []) {
  const salary = emp.monthly_salary ?? 0;
  const dayRate = salary / m.rate_days;
  const daysInMonth = m.days.length;
  const counted = s.employed_days - s.upcoming; // days that have happened
  const baseFor = (n) => (n >= daysInMonth ? salary : Math.min(salary, dayRate * n));
  const base = baseFor(counted);
  const unpaidDays = s.absent + s.unpaid_leave + s.half_day * 0.5;
  // Unpaid for every day so far (e.g. away the whole month): nothing, even in a month shorter
  // than the 30 days the day rate is worked out on.
  const earned = counted > 0 && unpaidDays >= counted ? 0 : Math.max(0, base - dayRate * unpaidDays);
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
    days_so_far: counted,
    upcoming_days: s.upcoming, // not saved: a month is only finalised once it's over
    still_to_come: round2(baseFor(s.employed_days) - base), // salary for the days still to come
    unpaid_days: unpaidDays,
    day_rate: round2(dayRate),
    earned_salary: round2(earned),
    additions: round2(additions),
    deductions: round2(deductions),
    net_pay: round2(earned + additions - deductions),
  };
}

const LEAVE_STATUSES = ["paid_leave", "sick_leave", "unpaid_leave"];

/**
 * Leave as periods: a run of days with the same leave for one person, carried over weekly
 * offs and holidays (gaps of up to 4 days with nothing else marked), so a month away is one
 * period, not four. Returns the periods that overlap [from, to], newest data from the marks:
 * { employee_id, full_name, status, from, to, days, note }.
 */
async function leavePeriods(conn, companyId, { from, to, employeeId = null }) {
  // Look a little either side so a period that starts before `from` or ends after `to` is whole.
  const lo = addDays(from, -120);
  const hi = addDays(to, 120);
  const who = employeeId ? "AND a.employee_id = ?" : "";
  const args = (extra) => (employeeId ? [companyId, lo, hi, extra, employeeId] : [companyId, lo, hi, extra]);
  const [leaves] = await conn.query(
    `SELECT a.employee_id, e.full_name, a.date, a.status, a.note
     FROM attendance a JOIN employees e ON e.id = a.employee_id
     WHERE a.company_id = ? AND a.date BETWEEN ? AND ? AND a.status IN (?) ${who}`,
    args(LEAVE_STATUSES)
  );
  if (!leaves.length) return [];
  // Other marks of the same people break a run (leave, a day at work, leave again).
  const ids = [...new Set(leaves.map((r) => r.employee_id))];
  const [others] = await conn.query(
    `SELECT a.employee_id, a.date, a.status FROM attendance a
     WHERE a.company_id = ? AND a.date BETWEEN ? AND ? AND a.status NOT IN (?) AND a.employee_id IN (?)`,
    [companyId, lo, hi, LEAVE_STATUSES, ids]
  );
  const rows = [...leaves, ...others].sort((x, y) => x.employee_id - y.employee_id || (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
  const periods = [];
  let run = null;
  const close = () => {
    if (run) periods.push(run);
    run = null;
  };
  for (const r of rows) {
    const leave = LEAVE_STATUSES.includes(r.status);
    const joins =
      run && run.employee_id === r.employee_id && leave && r.status === run.status && (Date.parse(r.date) - Date.parse(run.to)) / 86400000 <= 4;
    if (joins) {
      run.to = r.date;
      run.days++;
      run.note ??= r.note;
      continue;
    }
    close();
    if (leave) run = { employee_id: r.employee_id, full_name: r.full_name, status: r.status, from: r.date, to: r.date, days: 1, note: r.note };
  }
  close();
  return periods.filter((p) => p.to >= from && p.from <= to);
}

module.exports = {
  MONTH,
  LEAVE_STATUSES,
  leavePeriods,
  STATUSES,
  RATE_DAYS,
  addDays,
  calendarOf,
  companyCalendar,
  companyToday,
  parseMonth,
  monthOf,
  previousMonth,
  monthInfo,
  monthEmployees,
  monthHolidays,
  monthMarks,
  summarise,
  computePay,
  round2,
};
