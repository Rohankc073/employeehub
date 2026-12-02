// Nepal offices count attendance and payroll in Nepali (Bikram Sambat) months, paid on the
// 1st of the next Nepali month, and a day's pay is salary ÷ the days in that month.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD, getWorkbook, sheetRows } = require("./helpers");
const nepali = require("../src/lib/nepaliCalendar");

// Mangsir 2082 runs 17 Nov – 15 Dec 2025 (29 days); 16 Nov 2025 is the last day of Kartik.
const MONTH = "2082-08";
const LEN = nepali.daysInMonth(2082, 8);

let app, admin, hr, N, U, ram, sita;
const post = (s, url, body = {}) => s.agent.post(url).set("X-CSRF-Token", s.csrf).send(body);
const put = (s, url, body) => s.agent.put(url).set("X-CSRF-Token", s.csrf).send(body);
const patch = (s, url, body) => s.agent.patch(url).set("X-CSRF-Token", s.csrf).send(body);
const att = (q = "") => `/api/companies/${N.id}/attendance${q}`;
const pay = (path = "") => `/api/companies/${N.id}/payroll${path}`;

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local" });
  admin = await signIn(app, "owner@test.local");
  N = (await post(admin, "/api/companies", { name: "Himal", code: "HIMAL", country: "Nepal", weekly_off_days: [] })).body.data;
  U = (await post(admin, "/api/companies", { name: "Dune", code: "DUNE", weekly_off_days: [] })).body.data;
  await post(admin, "/api/hr-accounts", { name: "Hari", email: "hari@test.local", password: PASSWORD, companyIds: [N.id, U.id] });
  hr = await signIn(app, "hari@test.local");
  const add = async (body) => {
    const res = await post(hr, `/api/companies/${N.id}/employees`, { status: "active", salary_currency: "NPR", ...body });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.data;
  };
  ram = await add({ first_name: "Ram", joining_date: "2024-01-01", monthly_salary: 58000 });
  // Joins on 11 Mangsir 2082.
  sita = await add({ first_name: "Sita", joining_date: nepali.toAd(2082, 8, 11), monthly_salary: 29000 });
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

test("the calendar matches known Nepali dates", () => {
  assert.equal(nepali.toAd(2082, 1, 1), "2025-04-14"); // Nepali New Year 2082
  assert.equal(nepali.toAd(2083, 1, 1), "2026-04-14");
  assert.equal(nepali.toAd(2082, 8, 1), "2025-11-17");
  assert.deepEqual(nepali.fromAd("2025-11-16"), { year: 2082, month: 7, day: 30 });
  assert.equal(nepali.formatBs("2025-12-01"), "15 Mangsir 2082");
  assert.equal(LEN, 29);
});

test("attendance for a Nepal office is laid out by Nepali month", async () => {
  const res = await hr.agent.get(att(`?month=${MONTH}`));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  assert.equal(d.calendar, "bs");
  assert.equal(d.label, "Mangsir 2082");
  assert.equal(d.start, "2025-11-17");
  assert.equal(d.end, nepali.toAd(2082, 8, LEN));
  assert.equal(d.days.length, LEN);
  assert.deepEqual(d.days[0], { date: "2025-11-17", dow: "MON", bs_day: 1, holiday: null });
  assert.equal(d.pay_date, nepali.toAd(2082, 9, 1)); // 1 Poush
  assert.equal(d.employees.find((e) => e.id === sita.id).summary.employed_days, LEN - 10);
});

test("a day's pay is salary ÷ the days in that Nepali month", async () => {
  const absent = [nepali.toAd(2082, 8, 3), nepali.toAd(2082, 8, 4)];
  const r = await put(hr, att(), { entries: absent.map((date) => ({ employee_id: ram.id, date, status: "absent" })) });
  assert.equal(r.status, 200, JSON.stringify(r.body));

  const p = (await hr.agent.get(pay(`/${MONTH}`))).body.data;
  assert.equal(p.label, "Mangsir 2082");
  assert.equal(p.rate_days, LEN);
  const R = p.items.find((i) => i.employee_id === ram.id);
  assert.equal(R.days_in_month, LEN);
  assert.equal(R.day_rate, 2000); // 58,000 ÷ 29
  assert.equal(R.earned_salary, 54000);
  const S = p.items.find((i) => i.employee_id === sita.id);
  assert.equal(S.employed_days, LEN - 10);
  assert.equal(S.earned_salary, 1000 * (LEN - 10)); // 29,000 ÷ 29 per day employed
});

test("finalising locks that Nepali month only, not the English month around it", async () => {
  const fin = await post(hr, pay(`/${MONTH}/finalize`));
  assert.equal(fin.status, 200, JSON.stringify(fin.body));

  const inside = await put(hr, att(), { entries: [{ employee_id: ram.id, date: "2025-11-20", status: "present" }] });
  assert.equal(inside.status, 409);
  assert.match(inside.body.error.message, /Mangsir 2082/);
  // 16 Nov 2025 is 30 Kartik, a different (open) Nepali month.
  const before = await put(hr, att(), { entries: [{ employee_id: ram.id, date: "2025-11-16", status: "present" }] });
  assert.equal(before.status, 200, JSON.stringify(before.body));

  const year = (await hr.agent.get(pay("?year=2082"))).body.data;
  assert.deepEqual(
    year.map((m) => m.month),
    [MONTH]
  );
  const { res: xl, wb } = await getWorkbook(hr.agent, pay(`/${MONTH}/export.xlsx`));
  assert.match(xl.headers["content-disposition"], /Payroll_Himal_Mangsir_2082\.xlsx/);
  const rows = sheetRows(wb.getWorksheet("Payroll"));
  assert.equal(rows[2][0], "Payroll for Mangsir 2082");
  const days = rows[4].indexOf("Days employed");
  assert.ok(days > 0);
  assert.equal(rows[5][days], LEN);
  // Nepali rupees: the currency in front, grouped in lakhs.
  const salary = wb.getWorksheet("Payroll").getRow(5).getCell(rows[4].indexOf("Monthly salary") + 1).numFmt;
  assert.match(salary, /\[>=100000\]"NPR "##\\?,##\\?,##0\.00/);
  const slip = (await hr.agent.get(pay(`/${MONTH}/payslips/${ram.id}`))).body.data;
  assert.equal(slip.pay_date, nepali.toAd(2082, 9, 1));
  assert.equal(slip.item.net_pay, 54000);
});

test("holidays are listed by Nepali year and respect the lock", async () => {
  const locked = await post(hr, `/api/companies/${N.id}/holidays`, { date: "2025-11-20", name: "Locked day" });
  assert.equal(locked.status, 409);
  const ok = await post(hr, `/api/companies/${N.id}/holidays`, { date: nepali.toAd(2082, 6, 16), name: "Vijaya Dashami" });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const list = (await hr.agent.get(`/api/companies/${N.id}/holidays?year=2082`)).body.data;
  assert.deepEqual(
    list.map((h) => h.name),
    ["Vijaya Dashami"]
  );
  assert.deepEqual((await hr.agent.get(`/api/companies/${N.id}/holidays?year=2083`)).body.data, []);
});

test("other offices keep ordinary months", async () => {
  const d = (await hr.agent.get(`/api/companies/${U.id}/attendance?month=2026-02`)).body.data;
  assert.equal(d.calendar, "ad");
  assert.equal(d.label, "February 2026");
  assert.equal(d.days.length, 28);
  assert.equal(d.rate_days, 30);
  assert.equal(d.pay_date, null);
});

test("an office with payroll can't move into or out of Nepal", async () => {
  const out = await patch(admin, `/api/companies/${N.id}`, { country: "India" });
  assert.equal(out.status, 409);
  assert.match(out.body.error.message, /Nepali months/);
  // No payroll yet: moving is fine.
  const into = await patch(admin, `/api/companies/${U.id}`, { country: "Nepal" });
  assert.equal(into.status, 200, JSON.stringify(into.body));
  const back = await patch(admin, `/api/companies/${U.id}`, { country: "United Arab Emirates" });
  assert.equal(back.status, 200);
});
