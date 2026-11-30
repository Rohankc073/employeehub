const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD } = require("./helpers");

// February 2026: 28 days, Sundays are the 1st, 8th, 15th and 22nd (the company's weekly off).
const MONTH = "2026-02";

let app, admin, hr, otherHr, A, B, rohan, asha, kiran, ola, candidate, outsider;

const post = (s, url, body = {}) => s.agent.post(url).set("X-CSRF-Token", s.csrf).send(body);
const put = (s, url, body) => s.agent.put(url).set("X-CSRF-Token", s.csrf).send(body);
const patch = (s, url, body) => s.agent.patch(url).set("X-CSRF-Token", s.csrf).send(body);
const del = (s, url) => s.agent.delete(url).set("X-CSRF-Token", s.csrf);

const att = (q = "") => `/api/companies/${A.id}/attendance${q}`;
const pay = (path = "") => `/api/companies/${A.id}/payroll${path}`;
const mark = (employee_id, date, status) => ({ employee_id, date, status });

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local" });
  admin = await signIn(app, "owner@test.local");
  A = (await post(admin, "/api/companies", { name: "Acme", code: "ACME" })).body.data;
  B = (await post(admin, "/api/companies", { name: "Bolt", code: "BOLT" })).body.data;
  await post(admin, "/api/hr-accounts", { name: "Hema", email: "hema@test.local", password: PASSWORD, companyIds: [A.id] });
  await post(admin, "/api/hr-accounts", { name: "Omar", email: "omar@test.local", password: PASSWORD, companyIds: [B.id] });
  hr = await signIn(app, "hema@test.local");
  otherHr = await signIn(app, "omar@test.local");

  const add = async (company, body) => {
    const res = await post(company === A ? hr : admin, `/api/companies/${company.id}/employees`, body);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.data;
  };
  rohan = await add(A, { first_name: "Rohan", status: "active", joining_date: "2024-01-01", monthly_salary: 3000 });
  asha = await add(A, { first_name: "Asha", status: "active", joining_date: "2026-02-16", monthly_salary: 6000 });
  kiran = await add(A, { first_name: "Kiran", status: "active", joining_date: "2024-01-01", monthly_salary: 3000 });
  ola = await add(A, { first_name: "Ola", status: "active", joining_date: "2024-01-01" });
  candidate = await add(A, { first_name: "Neel" });
  outsider = await add(B, { first_name: "Bilal", status: "active", joining_date: "2024-01-01", monthly_salary: 5000 });

  // Kiran leaves on 10 February.
  const ex = await post(hr, `/api/companies/${A.id}/employees/${kiran.id}/exit`, { exit_type: "resignation", notice_date: "2026-01-15", last_working_day: "2026-02-10" });
  assert.equal(ex.status, 201, JSON.stringify(ex.body));
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

test("holidays can be added once per date and listed by year", async () => {
  const res = await post(hr, `/api/companies/${A.id}/holidays`, { date: "2026-02-03", name: "Company day" });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal((await post(hr, `/api/companies/${A.id}/holidays`, { date: "2026-02-03", name: "Again" })).status, 409);
  assert.equal((await post(hr, `/api/companies/${A.id}/holidays`, { date: "2026-02-04", name: "" })).status, 422);
  const list = await hr.agent.get(`/api/companies/${A.id}/holidays?year=2026`);
  assert.deepEqual(list.body.data.map((h) => h.date), ["2026-02-03"]);
});

test("the attendance month lists employees on the payroll, weekly offs and holidays", async () => {
  const res = await hr.agent.get(att(`?month=${MONTH}`));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  assert.equal(d.days.length, 28);
  assert.equal(d.days[0].dow, "SUN");
  assert.equal(d.days.find((x) => x.date === "2026-02-03").holiday, "Company day");
  assert.equal(d.locked, false);
  const names = d.employees.map((e) => e.full_name);
  assert.deepEqual(names, ["Asha", "Kiran", "Ola", "Rohan"]); // no candidate, no other company
  const a = d.employees.find((e) => e.id === asha.id);
  assert.equal(a.employed_from, "2026-02-16");
  assert.equal(a.monthly_salary, undefined, "salary isn't sent with attendance");
  const k = d.employees.find((e) => e.id === kiran.id);
  assert.equal(k.employed_to, "2026-02-10");

  assert.equal((await hr.agent.get(att("?month=2026-13"))).status, 400);
});

test("HR marks days in bulk; wrong people, dates and statuses are refused", async () => {
  const res = await put(hr, att(), {
    entries: [
      mark(rohan.id, "2026-02-02", "absent"),
      mark(rohan.id, "2026-02-04", "absent"),
      mark(rohan.id, "2026-02-05", "unpaid_leave"),
      mark(rohan.id, "2026-02-06", "half_day"),
      mark(rohan.id, "2026-02-07", "half_day"),
      mark(rohan.id, "2026-02-09", "paid_leave"),
      mark(rohan.id, "2026-02-10", "present"),
    ],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.saved, 7);

  // Changing and clearing a day.
  await put(hr, att(), { entries: [mark(rohan.id, "2026-02-10", "sick_leave")] }).expect(200);
  await put(hr, att(), { entries: [mark(rohan.id, "2026-02-10", null)] }).expect(200);

  const beforeJoining = await put(hr, att(), { entries: [mark(asha.id, "2026-02-02", "present")] });
  assert.equal(beforeJoining.status, 400);
  assert.match(beforeJoining.body.error.message, /Asha wasn't employed/);
  assert.equal((await put(hr, att(), { entries: [mark(kiran.id, "2026-02-11", "present")] })).status, 400);
  assert.equal((await put(hr, att(), { entries: [mark(candidate.id, "2026-02-02", "present")] })).status, 400);
  assert.equal((await put(hr, att(), { entries: [mark(outsider.id, "2026-02-02", "present")] })).status, 400);
  assert.equal((await put(hr, att(), { entries: [mark(rohan.id, "2026-02-02", "late")] })).status, 422);

  const month = (await hr.agent.get(att(`?month=${MONTH}`))).body.data;
  const r = month.employees.find((e) => e.id === rohan.id);
  assert.equal(r.marks["2026-02-10"], undefined);
  assert.deepEqual(
    { absent: r.summary.absent, unpaid_leave: r.summary.unpaid_leave, half_day: r.summary.half_day, paid_leave: r.summary.paid_leave, week_off: r.summary.week_off, holiday: r.summary.holiday },
    { absent: 2, unpaid_leave: 1, half_day: 2, paid_leave: 1, week_off: 4, holiday: 1 }
  );
  // 28 days - 4 Sundays - 1 holiday - 6 marked = 17 left unmarked.
  assert.equal(r.summary.unmarked, 17);
});

test("other companies' HR can't see or change this attendance or payroll", async () => {
  await otherHr.agent.get(att(`?month=${MONTH}`)).expect(403);
  await put(otherHr, att(), { entries: [mark(rohan.id, "2026-02-02", "present")] }).expect(403);
  await otherHr.agent.get(pay(`/${MONTH}`)).expect(403);
});

test("payroll works out pay from salary, attendance and part months", async () => {
  const res = await hr.agent.get(pay(`/${MONTH}`));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const p = res.body.data;
  assert.equal(p.status, "draft");
  const by = Object.fromEntries(p.items.map((i) => [i.full_name, i]));

  // Rohan: 3000 / 30 = 100 a day; 2 absent + 1 unpaid + 2 half days = 4 unpaid days.
  assert.equal(by.Rohan.day_rate, 100);
  assert.equal(by.Rohan.unpaid_days, 4);
  assert.equal(by.Rohan.earned_salary, 2600);
  assert.equal(by.Rohan.net_pay, 2600);
  assert.equal(by.Rohan.unmarked_days, 17);

  // Asha joined on the 16th: 13 days x 200.
  assert.equal(by.Asha.employed_days, 13);
  assert.equal(by.Asha.earned_salary, 2600);

  // Kiran left on the 10th: 10 days x 100.
  assert.equal(by.Kiran.employed_days, 10);
  assert.equal(by.Kiran.earned_salary, 1000);

  // Ola has no salary on file: shown, flagged, paid 0.
  assert.equal(by.Ola.net_pay, 0);
  assert.deepEqual(p.totals.missing_salary, ["Ola"]);
  assert.equal(p.totals.net, 6200);
});

test("extra pay and deductions change net pay", async () => {
  const bonus = await post(hr, pay(`/${MONTH}/adjustments`), { employee_id: rohan.id, kind: "addition", label: "Bonus", amount: 500 });
  assert.equal(bonus.status, 201, JSON.stringify(bonus.body));
  const advance = await post(hr, pay(`/${MONTH}/adjustments`), { employee_id: rohan.id, kind: "deduction", label: "Advance", amount: "200.456" });
  assert.equal(advance.body.data.amount, 200.46);

  const bad = await post(hr, pay(`/${MONTH}/adjustments`), { employee_id: rohan.id, kind: "addition", label: "", amount: -5 });
  assert.equal(bad.status, 422);
  assert.ok(bad.body.error.details.fields.label && bad.body.error.details.fields.amount);
  assert.equal((await post(hr, pay(`/${MONTH}/adjustments`), { employee_id: candidate.id, kind: "addition", label: "Bonus", amount: 5 })).status, 400);

  let r = (await hr.agent.get(pay(`/${MONTH}`))).body.data.items.find((i) => i.employee_id === rohan.id);
  assert.equal(r.net_pay, 2899.54);

  await del(hr, pay(`/${MONTH}/adjustments/${advance.body.data.id}`)).expect(204);
  r = (await hr.agent.get(pay(`/${MONTH}`))).body.data.items.find((i) => i.employee_id === rohan.id);
  assert.equal(r.additions, 500);
  assert.equal(r.net_pay, 3100);
});

test("finalising freezes the figures and locks the month", async () => {
  const res = await post(hr, pay(`/${MONTH}/finalize`));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.status, "finalized");
  assert.equal(res.body.data.finalized_by_name, "Hema");
  assert.equal((await post(hr, pay(`/${MONTH}/finalize`))).status, 409);

  // Locked: attendance, holidays and extra pay.
  const locked = await put(hr, att(), { entries: [mark(rohan.id, "2026-02-11", "absent")] });
  assert.equal(locked.status, 409);
  assert.match(locked.body.error.message, /February 2026 is finalised/);
  assert.equal((await post(hr, `/api/companies/${A.id}/holidays`, { date: "2026-02-12", name: "Late add" })).status, 409);
  assert.equal((await post(hr, pay(`/${MONTH}/adjustments`), { employee_id: rohan.id, kind: "addition", label: "Bonus", amount: 5 })).status, 409);
  assert.equal((await hr.agent.get(att(`?month=${MONTH}`))).body.data.locked, true);

  // A later salary change doesn't touch the finalised month.
  await patch(hr, `/api/companies/${A.id}/employees/${rohan.id}`, { monthly_salary: 9000 }).expect(200);
  const after = (await hr.agent.get(pay(`/${MONTH}`))).body.data.items.find((i) => i.employee_id === rohan.id);
  assert.equal(after.monthly_salary, 3000);
  assert.equal(after.net_pay, 3100);

  const list = await hr.agent.get(pay("?year=2026"));
  assert.deepEqual(list.body.data.map((m) => m.month), [MONTH]);
  assert.equal(list.body.data[0].employees, 4);
});

test("payslips and the CSV export", async () => {
  const slip = await hr.agent.get(pay(`/${MONTH}/payslips/${rohan.id}`));
  assert.equal(slip.status, 200);
  assert.equal(slip.body.data.company.name, "Acme");
  assert.equal(slip.body.data.status, "finalized");
  assert.deepEqual(slip.body.data.adjustments.map((a) => a.label), ["Bonus"]);
  await hr.agent.get(pay(`/${MONTH}/payslips/${candidate.id}`)).expect(404);

  const csv = await hr.agent.get(pay(`/${MONTH}/export.csv`));
  assert.equal(csv.status, 200);
  assert.match(csv.headers["content-type"], /text\/csv/);
  assert.match(csv.headers["content-disposition"], /payroll-2026-02\.csv/);
  const lines = csv.text.replace(/^﻿/, "").trim().split("\r\n");
  assert.match(lines[0], /^Employee code,Name,/);
  assert.equal(lines.length, 5);
});

test("months that haven't started can't be finalised", async () => {
  const res = await post(hr, pay("/2099-01/finalize"));
  assert.equal(res.status, 400);
});

test("reopening unlocks the month and recalculates with today's salary", async () => {
  const res = await post(hr, pay(`/${MONTH}/reopen`));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.status, "draft");
  const r = res.body.data.items.find((i) => i.employee_id === rohan.id);
  assert.equal(r.monthly_salary, 9000);
  assert.equal(r.additions, 500, "extra pay is kept");
  await put(hr, att(), { entries: [mark(rohan.id, "2026-02-11", "present")] }).expect(200);
  assert.equal((await post(hr, pay(`/${MONTH}/reopen`))).status, 409);
});

test("attendance and payroll changes are audit-logged", async () => {
  const [rows] = await pool.query("SELECT DISTINCT CONCAT(entity_type, ':', action) AS a FROM audit_logs WHERE entity_type IN ('attendance','holiday','payroll')");
  const actions = new Set(rows.map((r) => r.a));
  for (const a of ["attendance:update", "holiday:create", "payroll:add_addition", "payroll:add_deduction", "payroll:remove_adjustment", "payroll:finalize", "payroll:reopen"]) {
    assert.ok(actions.has(a), `missing ${a}`);
  }
});
