const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD } = require("./helpers");

// March 2026: 31 days; Sundays (the company's weekly off) are the 1st, 8th, 15th, 22nd and 29th.
let app, admin, hr, otherHr, A, rohan, asha;

const post = (s, url, body = {}) => s.agent.post(url).set("X-CSRF-Token", s.csrf).send(body);
const put = (s, url, body) => s.agent.put(url).set("X-CSRF-Token", s.csrf).send(body);
const del = (s, url) => s.agent.delete(url).set("X-CSRF-Token", s.csrf);
const hol = (path = "") => `/api/companies/${A.id}/holidays${path}`;
const att = (path = "") => `/api/companies/${A.id}/attendance${path}`;

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local" });
  admin = await signIn(app, "owner@test.local");
  A = (await post(admin, "/api/companies", { name: "Acme", code: "ACME", weekly_off_days: ["SUN"] })).body.data;
  const B = (await post(admin, "/api/companies", { name: "Bolt", code: "BOLT" })).body.data;
  await post(admin, "/api/hr-accounts", { name: "Hema", email: "hema@test.local", password: PASSWORD, companyIds: [A.id] });
  await post(admin, "/api/hr-accounts", { name: "Omar", email: "omar@test.local", password: PASSWORD, companyIds: [B.id] });
  hr = await signIn(app, "hema@test.local");
  otherHr = await signIn(app, "omar@test.local");
  rohan = (await post(hr, `/api/companies/${A.id}/employees`, { first_name: "Rohan", status: "active", joining_date: "2024-01-01", monthly_salary: 3000 })).body.data;
  asha = (await post(hr, `/api/companies/${A.id}/employees`, { first_name: "Asha", status: "active", joining_date: "2026-03-20", monthly_salary: 6000 })).body.data;
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

test("a holiday can run over several days, and is listed and removed as one", async () => {
  const res = await post(hr, hol(), { name: "Spring break", date: "2026-03-09", end_date: "2026-03-13" });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body.data, { id: res.body.data.id, date: "2026-03-09", end_date: "2026-03-13", days: 5, name: "Spring break" });
  // A one-day holiday works as before (an empty last day means one day).
  const one = await post(hr, hol(), { name: "Founders day", date: "2026-03-20", end_date: "" });
  assert.equal(one.status, 201, JSON.stringify(one.body));
  assert.equal(one.body.data.days, 1);

  const list = (await hr.agent.get(hol("?year=2026"))).body.data;
  assert.deepEqual(
    list.map((h) => [h.name, h.date, h.end_date, h.days]),
    [
      ["Spring break", "2026-03-09", "2026-03-13", 5],
      ["Founders day", "2026-03-20", "2026-03-20", 1],
    ]
  );

  // Every day of it is a holiday in attendance.
  const month = (await hr.agent.get(att("?month=2026-03"))).body.data;
  assert.deepEqual(month.days.filter((d) => d.holiday).map((d) => d.date), ["2026-03-09", "2026-03-10", "2026-03-11", "2026-03-12", "2026-03-13", "2026-03-20"]);

  // Overlapping an existing holiday, backwards ranges and very long ranges are refused.
  assert.equal((await post(hr, hol(), { name: "Clash", date: "2026-03-12", end_date: "2026-03-16" })).status, 409);
  assert.equal((await post(hr, hol(), { name: "Back", date: "2026-03-25", end_date: "2026-03-24" })).status, 422);
  assert.equal((await post(hr, hol(), { name: "Long", date: "2026-04-01", end_date: "2026-07-01" })).status, 400);
  // Another company's HR can't remove it.
  assert.equal((await del(otherHr, hol(`/${res.body.data.id}`))).status, 403);

  await del(hr, hol(`/${res.body.data.id}`)).expect(204);
  const after = (await hr.agent.get(hol("?year=2026"))).body.data;
  assert.deepEqual(after.map((h) => h.name), ["Founders day"]);
  const [[left]] = await pool.query("SELECT COUNT(*) AS n FROM company_holidays WHERE company_id = ? AND name = 'Spring break'", [A.id]);
  assert.equal(Number(left.n), 0);
});

test("a person's leave for a period marks their working days only", async () => {
  // Rohan was marked present on one of the days: it becomes leave too.
  await put(hr, att(), { entries: [{ employee_id: rohan.id, date: "2026-03-03", status: "present" }] }).expect(200);
  const q = `?employee_id=${rohan.id}&from=2026-03-01&to=2026-03-31`;

  const preview = await hr.agent.get(att(`/leave${q}`));
  assert.equal(preview.status, 200, JSON.stringify(preview.body));
  // 31 days - 5 Sundays - 1 holiday (Founders day) = 25 working days.
  assert.deepEqual(preview.body.data, {
    from: "2026-03-01",
    to: "2026-03-31",
    name: "Rohan",
    days: 25,
    off_unpaid: 0,
    restored: 0,
    changed: 1,
    already: 0,
    off: 6,
    not_employed: 0,
    skipped: { days: 0, months: [] },
  });

  // The leave type has to be chosen: there is no default.
  const none = await post(hr, att("/leave"), { employee_id: rohan.id, from: "2026-03-01", to: "2026-03-31" });
  assert.equal(none.status, 422);
  assert.match(JSON.stringify(none.body), /Choose paid, sick or unpaid leave/);

  const res = await post(hr, att("/leave"), { employee_id: rohan.id, from: "2026-03-01", to: "2026-03-31", status: "unpaid_leave", note: "Family visit" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  // Unpaid leave takes in the Sundays and the holiday inside it: 25 working days + 6 off days.
  assert.equal(res.body.data.days, 31);
  assert.equal(res.body.data.off_unpaid, 6);
  const [rows] = await pool.query("SELECT status, note, COUNT(*) AS n FROM attendance WHERE employee_id = ? GROUP BY status, note", [rohan.id]);
  assert.deepEqual(rows.map((r) => [r.status, r.note, Number(r.n)]), [["unpaid_leave", "Family visit", 31]]);

  // A whole month of unpaid leave: no salary for the month.
  const p = (await hr.agent.get(`/api/companies/${A.id}/payroll/2026-03`)).body.data.items.find((i) => i.employee_id === rohan.id);
  assert.equal(p.unpaid_leave_days, 31);
  assert.equal(p.earned_salary, 0);
  assert.equal(p.net_pay, 0);

  // Doing it again changes nothing; switching it to paid leave changes the working days and
  // gives the Sundays and holiday back as paid days off.
  const again = await hr.agent.get(att(`/leave${q}&status=unpaid_leave`));
  assert.equal(again.body.data.days, 0);
  assert.equal(again.body.data.already, 31);
  const paid = await post(hr, att("/leave"), { employee_id: rohan.id, from: "2026-03-01", to: "2026-03-31", status: "paid_leave" });
  assert.equal(paid.body.data.changed, 25);
  assert.equal(paid.body.data.restored, 6);
  const [rows2] = await pool.query("SELECT status, COUNT(*) AS n FROM attendance WHERE employee_id = ? GROUP BY status", [rohan.id]);
  assert.deepEqual(rows2.map((r) => [r.status, Number(r.n)]), [["paid_leave", 25]]);
  const p2 = (await hr.agent.get(`/api/companies/${A.id}/payroll/2026-03`)).body.data.items.find((i) => i.employee_id === rohan.id);
  assert.equal(p2.earned_salary, 3000);
});

test("a whole month unpaid pays nothing, even in a 28-day month", () => {
  const { parseMonth, computePay } = require("../src/modules/attendance/month");
  const m = parseMonth("2026-02");
  const emp = { id: 1, monthly_salary: 3000, currency: "AED" };
  const s = { present: 0, absent: 0, half_day: 0, paid_leave: 0, unpaid_leave: 28, sick_leave: 0, week_off: 0, holiday: 0, unmarked: 0, upcoming: 0, employed_days: 28 };
  assert.equal(computePay(m, emp, s).earned_salary, 0); // 28 × 100 would leave 200
  // One paid day still earns: 27 unpaid days = 2,700 off.
  assert.equal(computePay(m, emp, { ...s, unpaid_leave: 27, present: 1 }).earned_salary, 300);
});

test("leave skips days before someone joined and months whose payroll is finalised", async () => {
  // Asha joined on 20 March: only her days from then count.
  const preview = (await hr.agent.get(att(`/leave?employee_id=${asha.id}&from=2026-03-01&to=2026-03-31`))).body.data;
  assert.equal(preview.not_employed, 19);
  // 20–31 March: 12 days, minus Sundays 22 and 29 and the holiday on the 20th = 9.
  assert.equal(preview.days, 9);

  // Finalise March: its days are left alone and named.
  await post(hr, `/api/companies/${A.id}/payroll/2026-03/finalize`).expect(200);
  const locked = (await hr.agent.get(att(`/leave?employee_id=${asha.id}&from=2026-03-25&to=2026-04-03`))).body.data;
  assert.equal(locked.skipped.months.length, 1);
  assert.equal(locked.skipped.days, 6); // 25–31 March without Sunday the 29th
  const res = await post(hr, att("/leave"), { employee_id: asha.id, from: "2026-03-25", to: "2026-04-03", status: "sick_leave" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const [rows] = await pool.query("SELECT date FROM attendance WHERE employee_id = ? ORDER BY date", [asha.id]);
  assert.ok(rows.every((r) => r.date >= "2026-04-01"), "nothing written into finalised March");

  // Bad requests.
  assert.equal((await post(hr, att("/leave"), { employee_id: asha.id, from: "2026-04-10", to: "2026-04-01", status: "paid_leave" })).status, 422);
  assert.equal((await post(hr, att("/leave"), { employee_id: 999999, from: "2026-04-10", to: "2026-04-11", status: "paid_leave" })).status, 404);
  assert.equal((await post(otherHr, att("/leave"), { employee_id: asha.id, from: "2026-04-10", to: "2026-04-11", status: "paid_leave" })).status, 403);
  // Leave can be planned ahead.
  const ahead = await post(hr, att("/leave"), { employee_id: asha.id, from: "2027-01-04", to: "2027-01-08", status: "paid_leave" });
  assert.equal(ahead.status, 200, JSON.stringify(ahead.body));
  assert.equal(ahead.body.data.days, 5);
});

test("a person's leave is listed as periods, can be cancelled, and shows on the dashboard", async () => {
  const { addDays, companyToday } = require("../src/modules/attendance/month");
  const today = await companyToday(pool, A.id);
  const rohanQ = `?employee_id=${rohan.id}`;

  // On leave now: from two days ago to five days ahead (Sundays inside stay as they are).
  await post(hr, att("/leave"), { employee_id: rohan.id, from: addDays(today, -2), to: addDays(today, 5), status: "paid_leave", note: "Trip" }).expect(200);
  // Coming up: sick leave in ten days.
  await post(hr, att("/leave"), { employee_id: asha.id, from: addDays(today, 10), to: addDays(today, 11), status: "sick_leave" }).expect(200);

  const list = (await hr.agent.get(att(`/leave/periods${rohanQ}`))).body.data;
  assert.equal(list.today, today);
  const now = list.periods.find((p) => p.from <= today && p.to >= today);
  assert.ok(now, JSON.stringify(list));
  assert.equal(now.status, "paid_leave");
  assert.equal(now.note, "Trip");
  assert.ok(now.from <= addDays(today, -1) && now.to >= addDays(today, 4), "one period across the weekly off");

  const stats = (await hr.agent.get(`/api/companies/${A.id}/stats`)).body.data;
  assert.equal(stats.today, today);
  assert.deepEqual(stats.on_leave.map((p) => p.full_name), ["Rohan"]);
  assert.deepEqual(stats.upcoming_leave.map((p) => [p.full_name, p.status, p.from]), [["Asha", "sick_leave", addDays(today, 10)]]);
  if (stats.today_attendance.expected) assert.equal(stats.today_attendance.on_leave, 1);
  assert.ok(stats.payroll.current.label && stats.payroll.previous.label);
  assert.ok(Array.isArray(stats.holidays));

  // Another company's HR sees none of it and can't cancel it.
  assert.equal((await otherHr.agent.get(att(`/leave/periods${rohanQ}`))).status, 403);
  assert.equal((await post(otherHr, att("/leave/cancel"), { employee_id: rohan.id, from: today, to: addDays(today, 5) })).status, 403);

  // End it early: from tomorrow on is cleared, the days already taken stay.
  const end = await post(hr, att("/leave/cancel"), { employee_id: rohan.id, from: addDays(today, 1), to: addDays(today, 5) });
  assert.equal(end.status, 200, JSON.stringify(end.body));
  assert.ok(end.body.data.cancelled >= 4);
  const [left] = await pool.query("SELECT MAX(date) AS last FROM attendance WHERE employee_id = ? AND date >= ?", [rohan.id, addDays(today, -2)]);
  assert.equal(left[0].last, today);

  // Nothing left to cancel there.
  assert.equal((await post(hr, att("/leave/cancel"), { employee_id: rohan.id, from: addDays(today, 1), to: addDays(today, 5) })).status, 400);
  // Cancelling Asha's upcoming leave clears it from the dashboard.
  await post(hr, att("/leave/cancel"), { employee_id: asha.id, from: addDays(today, 10), to: addDays(today, 11) }).expect(200);
  const after = (await hr.agent.get(`/api/companies/${A.id}/stats`)).body.data;
  assert.deepEqual(after.upcoming_leave, []);
});
