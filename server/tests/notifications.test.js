const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD, request } = require("./helpers");
const env = require("../src/config/env");
const { uaeNow } = require("../src/modules/notifications/notifications.routes");

let app, admin, hr, otherHr, A, emp;
const post = (s, url, body = {}) => s.agent.post(url).set("X-CSRF-Token", s.csrf).send(body);
const put = (s, url, body) => s.agent.put(url).set("X-CSRF-Token", s.csrf).send(body);

const today = uaeNow().date;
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
