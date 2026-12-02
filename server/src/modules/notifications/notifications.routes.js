// Reminders for HR, worked out live (nothing stored):
//  • today's attendance not done after the reminder hour (the office's local time)
//  • earlier working days in the last two weeks still not marked
//  • last month's payroll not finalised yet
// Each person can mark reminders as read (remembered in notification_reads). A reminder that
// is still true comes back under a new id when things move on (a new day, a new month).
const express = require("express");
const { z } = require("zod");
const { validate } = require("../../lib/validate");
const { pool } = require("../../db/pool");
const env = require("../../config/env");
const { calendarOf, parseMonth, monthOf, previousMonth, monthEmployees, monthHolidays, monthMarks } = require("../attendance/month");
const { officeOf, localNow } = require("../../lib/offices");

const router = express.Router();

const LOOKBACK_DAYS = 14;
/** Today's date and hour where the company's office is. */
const companyNow = (company, now = new Date()) => localNow(officeOf(company.country).timeZone, now);

function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const label = (date, opts) => new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { timeZone: "UTC", ...opts });

/** For each date in [from, to], how many people should have been marked and weren't. */
async function unmarkedByDate(conn, companyId, from, to, calendar) {
  const out = new Map();
  const months = [...new Set([monthOf(from, calendar), monthOf(to, calendar)])];
  for (const month of months) {
    const m = parseMonth(month, calendar);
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
  const { date: today, hour } = companyNow(company, now);
  const calendar = calendarOf(company.country);
  const items = [];
  const base = `/c/${company.id}`;
  const byDate = await unmarkedByDate(conn, company.id, addDays(today, -LOOKBACK_DAYS), today, calendar);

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
      // Many days missing: open the "fill past days" sheet rather than one day.
      link: earlier.length > 1 ? `${base}/attendance?fill=1` : `${base}/attendance?date=${first}`,
    });
  }

  // Last month's payroll, once the month is over (the last Nepali month for Nepal offices).
  const lastMonth = previousMonth(today, calendar);
  const [[run]] = await conn.query("SELECT id FROM payroll_runs WHERE company_id = ? AND period = ?", [company.id, `${lastMonth}-01`]);
  if (!run) {
    const m = parseMonth(lastMonth, calendar);
    const people = await monthEmployees(conn, company.id, m);
    if (people.length) {
      items.push({
        id: `payroll-${company.id}-${lastMonth}`,
        kind: "payroll_due",
        tone: "info",
        count: 1,
        company_id: company.id,
        company_name: company.name,
        title: `Payroll for ${calendar === "bs" ? m.label.split(" ")[0] : label(m.period, { month: "long" })} isn't finalised`,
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
      ? await pool.query("SELECT id, name, country FROM companies WHERE status = 'active' ORDER BY name")
      : user.companyIds.length
        ? await pool.query("SELECT id, name, country FROM companies WHERE id IN (?) ORDER BY name", [user.companyIds])
        : [[]];

  const now = new Date();
  const items = [];
  const today = {};
  for (const c of companies) {
    const r = await companyReminders(pool, c, now);
    items.push(...r.items);
    if (r.today) today[c.id] = r.today;
  }
  const [reads] = await pool.query("SELECT notification_id FROM notification_reads WHERE user_id = ?", [user.id]);
  const read = new Set(reads.map((r) => r.notification_id));
  for (const i of items) i.read = read.has(i.id);
  // Unread first, then by kind and company.
  const order = { attendance_earlier: 0, attendance_today: 1, payroll_due: 2 };
  items.sort((a, b) => a.read - b.read || order[a.kind] - order[b.kind] || a.company_name.localeCompare(b.company_name));

  res.json({
    data: {
      items,
      unread: items.filter((i) => !i.read).length,
      today, // per company: { working, missing } for today's attendance
      reminder_hour: env.ATTENDANCE_REMINDER_HOUR, // in each office's local time
    },
  });
});

// Mark reminders as read for the signed-in person (one, or all of them at once).
const readBody = z.object({
  ids: z
    .array(z.string().regex(/^[a-z_]+(-[\w-]+)*$/, "Unknown reminder.").max(120))
    .min(1)
    .max(200),
});
router.post("/read", validate(readBody), async (req, res) => {
  const ids = [...new Set(req.valid.body.ids)];
  await pool.query("INSERT INTO notification_reads (user_id, notification_id) VALUES ? ON DUPLICATE KEY UPDATE read_at = read_at", [
    ids.map((id) => [req.user.id, id]),
  ]);
  // Old reminders never come back under the same id, so their rows can go.
  await pool.query("DELETE FROM notification_reads WHERE user_id = ? AND read_at < NOW() - INTERVAL 90 DAY", [req.user.id]);
  res.status(204).end();
});

module.exports = router;
module.exports.companyNow = companyNow;
module.exports.unmarkedByDate = unmarkedByDate;
