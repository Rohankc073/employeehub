const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD, request } = require("./helpers");
const env = require("../src/config/env");
const { companyNow } = require("../src/modules/notifications/notifications.routes");
const { localNow } = require("../src/lib/offices");

let app, admin, hr, otherHr, A, emp;
const post = (s, url, body = {}) => s.agent.post(url).set("X-CSRF-Token", s.csrf).send(body);
const put = (s, url, body) => s.agent.put(url).set("X-CSRF-Token", s.csrf).send(body);

const today = companyNow({ country: "United Arab Emirates" }).date; // companies default to a UAE office
const addDays = (date, n) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const originalHour = env.ATTENDANCE_REMINDER_HOUR;

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local" });
  admin = await signIn(app, "owner@test.local");
  // No weekly offs, so every day is a working day and the counts are exact.
  A = (await post(admin, "/api/companies", { name: "Acme", code: "ACME", weekly_off_days: [] })).body.data;
  const B = (await post(admin, "/api/companies", { name: "Bolt", code: "BOLT" })).body.data;
  await post(admin, "/api/hr-accounts", { name: "Hema", email: "hema@test.local", password: PASSWORD, companyIds: [A.id] });
  await post(admin, "/api/hr-accounts", { name: "Omar", email: "omar@test.local", password: PASSWORD, companyIds: [B.id] });
  hr = await signIn(app, "hema@test.local");
  otherHr = await signIn(app, "omar@test.local");
  emp = (await post(hr, `/api/companies/${A.id}/employees`, { first_name: "Rohan", status: "active", joining_date: addDays(today, -60), monthly_salary: 3000 })).body.data;
});

after(async () => {
  env.ATTENDANCE_REMINDER_HOUR = originalHour;
  await app.locals.sessionStore.close();
  await pool.end();
});

const kinds = (res) => res.body.data.items.map((i) => i.kind).sort();

test("HR is reminded about today, earlier missing days and last month's payroll", async () => {
  env.ATTENDANCE_REMINDER_HOUR = 0; // past the reminder time, whatever the clock says
  const res = await hr.agent.get("/api/notifications");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(kinds(res), ["attendance_earlier", "attendance_today", "payroll_due"]);
  const t = res.body.data.items.find((i) => i.kind === "attendance_today");
  assert.equal(t.body, "1 of 1 person not marked yet.");
  assert.equal(t.link, `/c/${A.id}/attendance?date=${today}`);
  const e = res.body.data.items.find((i) => i.kind === "attendance_earlier");
  assert.match(e.body, /^14 entries not marked/);
  assert.deepEqual(res.body.data.today[A.id], { working: 1, missing: 1 });
});

test("before the reminder hour there is no reminder for today", async () => {
  env.ATTENDANCE_REMINDER_HOUR = 24; // never reached
  const res = await hr.agent.get("/api/notifications");
  assert.ok(!kinds(res).includes("attendance_today"));
  assert.ok(kinds(res).includes("attendance_earlier"));
});

test("reminders can be marked as read, per person", async () => {
  env.ATTENDANCE_REMINDER_HOUR = 0;
  const before = (await hr.agent.get("/api/notifications")).body.data;
  const t = before.items.find((i) => i.kind === "attendance_today");
  assert.equal(t.read, false);
  assert.equal(before.unread, before.items.length);

  await post(hr, "/api/notifications/read", { ids: [t.id, t.id] }).expect(204);
  await post(hr, "/api/notifications/read", { ids: [t.id] }).expect(204); // twice is fine
  const after = (await hr.agent.get("/api/notifications")).body.data;
  assert.equal(after.items.find((i) => i.id === t.id).read, true);
  assert.equal(after.unread, before.unread - 1);
  assert.equal(after.items.at(-1).id, t.id, "read reminders go to the bottom");

  // Only for this person: the owner still sees it as new.
  const owner = (await admin.agent.get("/api/notifications")).body.data;
  assert.equal(owner.items.find((i) => i.id === t.id).read, false);

  assert.equal((await post(hr, "/api/notifications/read", { ids: [] })).status, 422);
  assert.equal((await post(hr, "/api/notifications/read", { ids: ["<script>"] })).status, 422);
});

test("earlier unmarked days can be filled as present in one go", async () => {
  const fill = `/api/companies/${A.id}/attendance/fill`;
  // Someone was absent on one of those days: that mark stays.
  await put(hr, `/api/companies/${A.id}/attendance`, { entries: [{ employee_id: emp.id, date: addDays(today, -3), status: "absent" }] }).expect(200);

  const preview = await hr.agent.get(fill);
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  assert.deepEqual(preview.body.data, {
    from: addDays(today, -60), // the earliest joining date
    to: addDays(today, -1), // yesterday
    days: 59,
    people: 1,
    skipped: { days: 0, months: [] },
  });

  // Nothing is saved by the preview, and other companies' HR can't fill.
  assert.equal((await otherHr.agent.get(fill)).status, 403);
  assert.equal((await post(otherHr, fill, { from: addDays(today, -60), to: addDays(today, -1) })).status, 403);
  assert.equal((await post(hr, fill, { from: today, to: addDays(today, 1) })).status, 400, "future days can't be filled");
  assert.equal((await post(hr, fill, { from: addDays(today, -1), to: addDays(today, -2) })).status, 400);
  assert.equal((await post(hr, fill, { from: addDays(today, -400), to: addDays(today, -1) })).status, 400, "a year at a time");

  const res = await post(hr, fill, { from: addDays(today, -60), to: addDays(today, -1) });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.filled, 59);
  assert.equal(res.body.data.people, 1);
  const [rows] = await pool.query("SELECT status, COUNT(*) AS n FROM attendance WHERE employee_id = ? GROUP BY status", [emp.id]);
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.status, Number(r.n)])), { absent: 1, present: 59 });

  // Filling again does nothing, and the earlier-days reminder is gone.
  assert.equal((await post(hr, fill, { from: addDays(today, -60), to: addDays(today, -1) })).body.data.filled, 0);
  env.ATTENDANCE_REMINDER_HOUR = 0;
  assert.ok(!kinds(await hr.agent.get("/api/notifications")).includes("attendance_earlier"));
  const [[log]] = await pool.query("SELECT summary FROM audit_logs WHERE action = 'fill_present' AND company_id = ?", [A.id]);
  assert.match(log.summary, /^59 unmarked days marked present/);
});

test("filling skips weekly offs, holidays and months whose payroll is finalised", async () => {
  const made = await post(admin, "/api/companies", { name: "Cora", code: "CORA", weekly_off_days: ["SUN"] }); // Sundays off
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const C = made.body.data;
  const joined = addDays(today, -75);
  await post(admin, `/api/companies/${C.id}/employees`, { first_name: "Cy", status: "active", joining_date: joined, monthly_salary: 100 }).expect(201);
  const holiday = addDays(today, -10);
  await post(admin, `/api/companies/${C.id}/holidays`, { date: holiday, name: "Founders day" });
  const lastMonth = addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
  const fin = await post(admin, `/api/companies/${C.id}/payroll/${lastMonth}/finalize`);
  assert.equal(fin.status, 200, JSON.stringify(fin.body));

  // Expected: working days from joining to yesterday, outside last month, not Sunday, not the holiday.
  let days = 0;
  let lockedDays = 0;
  for (let d = joined; d < today; d = addDays(d, 1)) {
    if (new Date(`${d}T00:00:00Z`).getUTCDay() === 0 || d === holiday) continue;
    if (d.slice(0, 7) === lastMonth) lockedDays++;
    else days++;
  }
  const { data } = (await admin.agent.get(`/api/companies/${C.id}/attendance/fill`)).body;
  assert.equal(data.days, days);
  assert.equal(data.skipped.days, lockedDays);
  assert.equal(data.skipped.months.length, 1);
});

test("marking the days clears the attendance reminders", async () => {
  env.ATTENDANCE_REMINDER_HOUR = 0;
  const entries = [];
  for (let i = 14; i >= 0; i--) entries.push({ employee_id: emp.id, date: addDays(today, -i), status: "present" });
  await put(hr, `/api/companies/${A.id}/attendance`, { entries }).expect(200);
  const res = await hr.agent.get("/api/notifications");
  assert.deepEqual(kinds(res), ["payroll_due"]);
  assert.deepEqual(res.body.data.today[A.id], { working: 1, missing: 0 });
});

test("people only see reminders for their own companies", async () => {
  const other = await otherHr.agent.get("/api/notifications");
  assert.equal(other.status, 200);
  assert.ok(other.body.data.items.every((i) => i.company_id !== A.id));
  const owner = await admin.agent.get("/api/notifications");
  assert.ok(owner.body.data.items.some((i) => i.company_id === A.id));
  await request(app).get("/api/notifications").expect(401);
});

test("each office is reminded on its own local date, and the country must be a supported office", async () => {
  const bad = await post(admin, "/api/companies", { name: "Gamma", code: "GAMMA", country: "Atlantis" });
  assert.equal(bad.status, 422);

  const us = await post(admin, "/api/companies", { name: "Delta", code: "DELTA", country: "United States", weekly_off_days: [] });
  assert.equal(us.status, 201, JSON.stringify(us.body));
  assert.equal(us.body.data.country, "United States");
  const usToday = localNow("America/New_York").date;
  await post(admin, `/api/companies/${us.body.data.id}/employees`, { first_name: "Dan", status: "active", joining_date: addDays(usToday, -5), monthly_salary: 100 });

  env.ATTENDANCE_REMINDER_HOUR = 0;
  const res = await admin.agent.get("/api/notifications");
  const t = res.body.data.items.find((i) => i.kind === "attendance_today" && i.company_id === us.body.data.id);
  assert.ok(t, JSON.stringify(res.body.data.items));
  assert.equal(t.link, `/c/${us.body.data.id}/attendance?date=${usToday}`);

  // The session's company list carries the country, so the app can label things for that office.
  const session = (await admin.agent.get("/api/auth/session")).body;
  assert.equal(session.companies.find((c) => c.id === us.body.data.id).country, "United States");
});
