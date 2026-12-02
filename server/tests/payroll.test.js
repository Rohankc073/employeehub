const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD, getWorkbook, getPdf, sheetRows } = require("./helpers");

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
  await require("../src/modules/offers/pdf").closeBrowser(); // the PDF tests start Chrome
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

  const { res: xl, wb } = await getWorkbook(hr.agent, pay(`/${MONTH}/export.xlsx`));
  assert.equal(xl.status, 200);
  assert.match(xl.headers["content-type"], /spreadsheetml/);
  assert.match(xl.headers["content-disposition"], /filename="Payroll_Acme_February_2026\.xlsx"/);
  const ws = wb.getWorksheet("Payroll");
  const rows = sheetRows(ws);
  // A heading: the company, then which month's payroll it is.
  assert.equal(rows[1][0], "Acme");
  assert.equal(rows[2][0], "Payroll for February 2026");
  assert.ok(ws.getCell("A1").isMerged, "the company name runs across the top");
  // The table starts on row 4.
  const head = rows[4];
  assert.equal(head[0], "Employee code");
  const NET = head.indexOf("Net pay");
  const SALARY = head.indexOf("Monthly salary");
  assert.ok(NET > 0 && SALARY > 0);
  const people = rows.slice(5, 9);
  assert.equal(people.length, 4);
  assert.equal((rows[9] ?? []).filter((v) => v != null).length, 0); // blank row before the total
  const total = rows[10];
  assert.equal(total[0], "TOTAL");
  assert.equal(total[1], "4 employees");
  const sum = people.reduce((a, r) => a + Number(r[NET]), 0);
  assert.equal(total[NET], Math.round(sum * 100) / 100);

  // The currency is shown in front of every amount, so no separate Currency column is visible.
  assert.match(ws.getRow(5).getCell(SALARY + 1).numFmt, /^"AED "#,##0\.00/);
  assert.match(ws.getRow(10).getCell(NET + 1).numFmt, /^"AED "/);
  const curCol = ws.getColumn(head.indexOf("Currency") + 1);
  assert.equal(curCol.hidden, true);
  // The total is a live formula over the rows above, so edits in Excel keep it right.
  const cur = curCol.letter;
  const net = ws.getColumn(NET + 1).letter;
  assert.equal(ws.getRow(10).getCell(NET + 1).value.formula, `SUMIF($${cur}$5:$${cur}$8,"AED",${net}5:${net}8)`);

  // Only the salary column has a filter button; the filter still covers the whole table, so
  // sorting by salary keeps each row together.
  const JSZip = require("jszip");
  const xml = await (await JSZip.loadAsync(xl.body)).file("xl/worksheets/sheet1.xml").async("string");
  const filter = xml.match(/<autoFilter[^>]*?(\/>|>[\s\S]*?<\/autoFilter>)/)[0];
  assert.match(filter, new RegExp(`ref="A4:${cur}8"`));
  const hidden = [...filter.matchAll(/<filterColumn colId="(\d+)" hiddenButton="1"\/>/g)].map((m) => Number(m[1]));
  assert.deepEqual(hidden, head.map((_, i) => i).filter((i) => i !== SALARY));

  assert.equal(ws.views[0].state, "frozen");
  assert.equal(ws.views[0].ySplit, 4);
  assert.equal(wb.worksheets.length, 1);
});

test("the payroll as a PDF: company, month, everyone's pay and the totals", async () => {
  const p = (await hr.agent.get(pay(`/${MONTH}`))).body.data;
  const { res, text, pages } = await getPdf(hr.agent, pay(`/${MONTH}/export.pdf`));
  assert.equal(res.status, 200, res.text);
  assert.match(res.headers["content-type"], /application\/pdf/);
  assert.match(res.headers["content-disposition"], /filename="Payroll_Acme_February_2026\.pdf"/);
  assert.equal(res.headers["cache-control"], "no-store");
  assert.equal(res.body.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pages >= 1);

  assert.match(text, /Acme/);
  assert.match(text, /Payroll\s+February 2026/);
  assert.match(text, /Finalised/);
  for (const i of p.items) assert.match(text, new RegExp(i.full_name), `${i.full_name} is missing`);
  // Money shows its currency in front, with two decimals.
  const money = (n) => `AED ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const aed = p.totals.by_currency.find((t) => t.currency === "AED");
  assert.ok(text.includes(money(aed.net)), `net total ${money(aed.net)} is missing`);
  assert.ok(text.includes(money(p.items[0].net_pay)));
  // Room to sign it off.
  assert.match(text, /Prepared by/);
  assert.match(text, /Approved by/);
});

test("a big payroll runs onto more pages, with the headings repeated", async () => {
  const { pdfPayrollHtml } = require("../src/modules/payroll/payrollPdf");
  const item = (n) => ({ employee_code: `ACME-${n}`, full_name: `Person ${n}`, designation: "Clerk", department: "Ops", monthly_salary: 3000, currency: "AED", days_so_far: 28, present_days: 20, paid_leave_days: 0, sick_leave_days: 0, absent_days: 0, unpaid_leave_days: 0, half_days: 0, unmarked_days: 0, unpaid_days: 0, earned_salary: 3000, additions: 0, deductions: 0, net_pay: 3000 });
  const items = Array.from({ length: 60 }, (_, i) => item(i + 1));
  const html = pdfPayrollHtml({
    company: { name: "Acme", color: "#0F6E66" },
    m: { label: "February 2026" },
    p: { status: "draft", items, totals: { by_currency: [{ currency: "AED", employees: 60, salaries: 180000, earned: 180000, additions: 0, deductions: 0, absence_deductions: 0, net: 180000 }], employees: 60 } },
  });
  // The column headings are a table header, which Chrome repeats at the top of every page.
  assert.match(html, /<thead>[\s\S]*Net pay[\s\S]*<\/thead>/);
  assert.match(html, /Draft/);
  // Names are escaped, so a name can't add markup to the document.
  const evil = pdfPayrollHtml({
    company: { name: "<b>Acme</b>", color: "#0F6E66" },
    m: { label: "February 2026" },
    p: { status: "draft", items: [{ ...item(1), full_name: "<img src=x onerror=alert(1)>" }], totals: { by_currency: [], employees: 1 } },
  });
  assert.doesNotMatch(evil, /<img src=x/);
  assert.doesNotMatch(evil, /<b>Acme<\/b>/);
});

test("months that haven't started can't be finalised", async () => {
  const res = await post(hr, pay("/2099-01/finalize"));
  assert.equal(res.status, 400);
});

test("the running month counts the days so far: days still to come aren't 'not marked' or paid yet, and it can't be finalised", async () => {
  // A company with no weekly offs, so every day is a working day.
  const C = (await post(admin, "/api/companies", { name: "Cove", code: "COVE", weekly_off_days: [] })).body.data;
  const e = (await post(admin, `/api/companies/${C.id}/employees`, { first_name: "Dev", status: "active", joining_date: "2024-01-01", monthly_salary: 3000 })).body.data;
  const { localNow } = require("../src/lib/offices");
  const today = localNow("Asia/Dubai").date; // the office's own day
  const month = today.slice(0, 7);

  const p = (await admin.agent.get(`/api/companies/${C.id}/payroll/${month}`)).body.data;
  const day = Number(today.slice(8));
  assert.equal(p.today, today);
  assert.equal(p.in_progress, true);
  assert.equal(p.day_of_month, day);
  const item = p.items.find((i) => i.employee_id === e.id);
  assert.equal(item.unmarked_days, day); // up to and including today
  assert.equal(item.upcoming_days, p.days_in_month - day);
  assert.equal(p.totals.upcoming_days, p.days_in_month - day);
  assert.equal(p.can_finalize, day === p.days_in_month);
  // Only the days so far count: pay up to today, the rest is still to come (not "taken off").
  assert.equal(item.days_so_far, day);
  const soFar = day >= p.days_in_month ? 3000 : Math.min(3000, 100 * day);
  assert.equal(item.earned_salary, soFar);
  assert.equal(item.still_to_come, 3000 - soFar);
  assert.equal(p.totals.still_to_come, 3000 - soFar);
  assert.equal(p.totals.absence_deductions, 0);

  // Present, absent and half day can't be marked ahead; leave can, and only counts once the day comes.
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  const tomorrow = d.toISOString().slice(0, 10);
  const ahead = await put(admin, `/api/companies/${C.id}/attendance`, { entries: [{ employee_id: e.id, date: tomorrow, status: "present" }] });
  assert.equal(ahead.status, 400);
  assert.match(ahead.body.error.message, /hasn't happened yet/);
  await put(admin, `/api/companies/${C.id}/attendance`, { entries: [{ employee_id: e.id, date: tomorrow, status: "unpaid_leave" }] }).expect(200);
  const again = (await admin.agent.get(`/api/companies/${C.id}/payroll/${month}`)).body.data.items.find((i) => i.employee_id === e.id);
  assert.equal(again.unpaid_days, 0);
  assert.equal(again.earned_salary, soFar);

  if (!p.can_finalize) {
    const res = await post(admin, `/api/companies/${C.id}/payroll/${month}/finalize`);
    assert.equal(res.status, 400);
    assert.match(res.body.error.message, /isn't over yet\. You can finalise it from its last day/);
  }
  // A month that's over is neither running nor blocked.
  const past = (await admin.agent.get(`/api/companies/${C.id}/payroll/2026-02`)).body.data;
  assert.equal(past.in_progress, false);
  assert.equal(past.can_finalize, true);
  assert.equal(past.totals.upcoming_days, 0);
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

test("salaries can be paid in AED or INR, and money is totalled per currency", async () => {
  const bad = await post(hr, `/api/companies/${A.id}/employees`, { first_name: "Zed", status: "active", joining_date: "2024-01-01", monthly_salary: 100, salary_currency: "EUR" });
  assert.equal(bad.status, 422);

  const res = await post(hr, `/api/companies/${A.id}/employees`, {
    first_name: "Priya",
    status: "active",
    joining_date: "2024-01-01",
    monthly_salary: 60000,
    salary_currency: "INR",
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const priya = res.body.data;
  assert.equal(priya.salary_currency, "INR");

  const MAR = "2026-03";
  const p = (await hr.agent.get(pay(`/${MAR}`))).body.data;
  const item = p.items.find((i) => i.employee_id === priya.id);
  assert.equal(item.currency, "INR");
  assert.equal(item.net_pay, 60000);
  assert.deepEqual(p.totals.by_currency.map((t) => t.currency), ["AED", "INR"]);
  const inr = p.totals.by_currency.find((t) => t.currency === "INR");
  assert.equal(inr.employees, 1);
  assert.equal(inr.net, 60000);
  const aed = p.totals.by_currency.find((t) => t.currency === "AED");
  assert.equal(aed.net, round(p.items.filter((i) => i.currency === "AED").reduce((t, i) => t + i.net_pay, 0)));

  const { res: xl, wb } = await getWorkbook(hr.agent, pay(`/${MAR}/export.xlsx`));
  assert.match(xl.headers["content-disposition"], /Payroll_Acme_March_2026_DRAFT\.xlsx/);
  const rows = sheetRows(wb.getWorksheet("Payroll"));
  assert.equal(rows[2][0], "Payroll for March 2026 (draft, not finalised yet)");
  const col = (name) => rows[4].indexOf(name);
  const totals = rows.filter((r) => r && /^TOTAL/.test(r[0]));
  assert.deepEqual(
    totals.map((r) => [r[0], r[1], r[col("Currency")], r[col("Monthly salary")], r[col("Net pay")]]),
    [
      ["TOTAL (AED)", `${p.totals.by_currency[0].employees} employees`, "AED", p.totals.by_currency[0].salaries, p.totals.by_currency[0].net],
      ["TOTAL (INR)", "1 employee", "INR", 60000, 60000],
    ]
  );

  // The PDF of a month still open says it's a draft, and totals each currency on its own,
  // rupees grouped in lakhs.
  const pdf = await getPdf(hr.agent, pay(`/${MAR}/export.pdf`));
  assert.equal(pdf.res.status, 200);
  assert.match(pdf.res.headers["content-disposition"], /Payroll_Acme_March_2026_DRAFT\.pdf/);
  assert.match(pdf.text, /Draft/);
  assert.match(pdf.text, /INR 60,000\.00/);
  assert.ok(pdf.text.includes(`AED ${p.totals.by_currency[0].net.toLocaleString("en-US", { minimumFractionDigits: 2 })}`));

  // Leaving the currency out of an edit keeps it; it can be switched back.
  const kept = await patch(hr, `/api/companies/${A.id}/employees/${priya.id}`, { monthly_salary: 65000 });
  assert.equal(kept.body.data.salary_currency, "INR");
  const back = await patch(hr, `/api/companies/${A.id}/employees/${priya.id}`, { salary_currency: "AED" });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.data.salary_currency, "AED");

  for (const currency of ["USD", "NPR"]) {
    const r = await patch(hr, `/api/companies/${A.id}/employees/${priya.id}`, { salary_currency: currency });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.salary_currency, currency);
  }
});

const round = (n) => Math.round(n * 100) / 100;
