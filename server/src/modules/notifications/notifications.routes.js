// Reminders for HR, worked out live (nothing stored):
//  • today's attendance not done after the reminder hour (UAE time)
//  • earlier working days in the last two weeks still not marked
//  • last month's payroll not finalised yet
const express = require("express");
const { pool } = require("../../db/pool");
const env = require("../../config/env");
const { parseMonth, monthEmployees, monthHolidays, monthMarks } = require("../attendance/month");

const router = express.Router();

const LOOKBACK_DAYS = 14;
const TZ_OFFSET_HOURS = 4; // Asia/Dubai, no daylight saving

/** Today's date and hour in the UAE. */
function uaeNow(now = new Date()) {
  const local = new Date(now.getTime() + TZ_OFFSET_HOURS * 3600 * 1000);
  return { date: local.toISOString().slice(0, 10), hour: local.getUTCHours() };
}

function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const label = (date, opts) => new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { timeZone: "UTC", ...opts });

/** For each date in [from, to], how many people should have been marked and weren't. */
async function unmarkedByDate(conn, companyId, from, to) {
  const out = new Map();
  const months = [...new Set([from.slice(0, 7), to.slice(0, 7)])];
  for (const month of months) {
    const m = parseMonth(month);
    const [employees, holidays, marks] = await Promise.all([monthEmployees(conn, companyId, m), monthHolidays(conn, companyId, m), monthMarks(conn, companyId, m)]);
    const holidayDates = new Set(holidays.map((h) => h.date));
    for (const { date, dow } of m.days) {
      if (date < from || date > to || holidayDates.has(date)) continue;
      let working = 0;
      let missing = 0;
      for (const e of employees) {
        if (date < e.employed_from || date > e.employed_to || e.off_days.includes(dow)) continue;
        working++;
        if (!marks.get(e.id)?.[date]) missing++;
      }
      if (working) out.set(date, { working, missing });
    }
  }
  return out;
}

async function companyReminders(conn, company, now) {
  const { date: today, hour } = uaeNow(now);
  const items = [];
  const base = `/c/${company.id}`;
  const byDate = await unmarkedByDate(conn, company.id, addDays(today, -LOOKBACK_DAYS), today);

  const t = byDate.get(today);
  const todayOpen = Boolean(t && t.missing);
  if (todayOpen && hour >= env.ATTENDANCE_REMINDER_HOUR) {
    items.push({
      id: `attendance-today-${company.id}-${today}`,
      kind: "attendance_today",
      tone: "warn",
      count: t.missing,
      company_id: company.id,
      company_name: company.name,
      title: "Today's attendance isn't done",
      body: `${t.missing} of ${t.working} ${t.working === 1 ? "person" : "people"} not marked yet.`,
      link: `${base}/attendance?date=${today}`,
    });
  }

  const earlier = [...byDate.entries()].filter(([d, v]) => d < today && v.missing).sort(([a], [b]) => (a < b ? -1 : 1));
  if (earlier.length) {
    const missing = earlier.reduce((n, [, v]) => n + v.missing, 0);
    const first = earlier[0][0];
    items.push({
      id: `attendance-earlier-${company.id}-${today}`,
      kind: "attendance_earlier",
      tone: "danger",
      count: missing,
      company_id: company.id,
      company_name: company.name,
      title: earlier.length === 1 ? `Attendance missing for ${label(first, { weekday: "short", day: "numeric", month: "short" })}` : `Attendance missing for ${earlier.length} days`,
      body: `${missing} ${missing === 1 ? "entry" : "entries"} not marked${earlier.length > 1 ? ` since ${label(first, { day: "numeric", month: "short" })}` : ""}.`,
      link: `${base}/attendance?date=${first}`,
    });
  }

  // Last month's payroll, once the month is over.
  const lastMonth = addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
  const [[run]] = await conn.query("SELECT id FROM payroll_runs WHERE company_id = ? AND period = ?", [company.id, `${lastMonth}-01`]);
  if (!run) {
    const m = parseMonth(lastMonth);
    const people = await monthEmployees(conn, company.id, m);
    if (people.length) {
      items.push({
        id: `payroll-${company.id}-${lastMonth}`,
        kind: "payroll_due",
        tone: "info",
        count: 1,
        company_id: company.id,
        company_name: company.name,
        title: `Payroll for ${label(m.period, { month: "long" })} isn't finalised`,
        body: `${people.length} ${people.length === 1 ? "person" : "people"} to pay.`,
        link: `${base}/payroll?month=${lastMonth}`,
      });
    }
  }

  return { items, today: t ? { working: t.working, missing: t.missing } : null };
}

router.get("/", async (req, res) => {
  const user = req.user;
  const [companies] =
    user.role === "super_admin"
      ? await pool.query("SELECT id, name FROM companies WHERE status = 'active' ORDER BY name")
      : user.companyIds.length
        ? await pool.query("SELECT id, name FROM companies WHERE id IN (?) ORDER BY name", [user.companyIds])
        : [[]];

  const now = new Date();
  const items = [];
  const today = {};
  for (const c of companies) {
    const r = await companyReminders(pool, c, now);
    items.push(...r.items);
    if (r.today) today[c.id] = r.today;
  }
  const order = { attendance_earlier: 0, attendance_today: 1, payroll_due: 2 };
  items.sort((a, b) => order[a.kind] - order[b.kind] || a.company_name.localeCompare(b.company_name));

  res.json({
    data: {
      items,
      today, // per company: { working, missing } for today's attendance
      reminder_hour: env.ATTENDANCE_REMINDER_HOUR,
      uae_date: uaeNow(now).date,
    },
  });
});

module.exports = router;
module.exports.uaeNow = uaeNow;
