// Company isolation: an HR account sees and changes only the companies it is linked to.
// Hema is HR for Acme only. Bolt's data must be out of her reach every way the API allows:
// Bolt's own URLs, Bolt's ids under Acme's URLs, Bolt's ids inside request bodies, and lists/search.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD, getWorkbook, sheetRows } = require("./helpers");

let app, admin, hr, A, B;
let bEmp, bCandidate, bDept, bDesig, bDoc, bAsset, bExit, bHoliday, bTemplate, bAdjustment;
const MONTH = "2026-03";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

const send = (s, method, url, body) => s.agent[method](url).set("X-CSRF-Token", s.csrf).send(body);
const post = (s, url, body = {}) => send(s, "post", url, body);
const ok = (res, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body.data;
};

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local" });
  admin = await signIn(app, "owner@test.local");
  A = ok(await post(admin, "/api/companies", { name: "Acme", code: "ACME" }), 201);
  B = ok(await post(admin, "/api/companies", { name: "Bolt", code: "BOLT" }), 201);
  await post(admin, "/api/hr-accounts", { name: "Hema", email: "hema@test.local", password: PASSWORD, companyIds: [A.id] });
  hr = await signIn(app, "hema@test.local");

  // Bolt's data, created by the super admin.
  const b = (path) => `/api/companies/${B.id}${path}`;
  bDept = ok(await post(admin, b("/departments"), { name: "Bolt Finance" }), 201);
  bDesig = ok(await post(admin, b("/designations"), { name: "Bolt Analyst" }), 201);
  bEmp = ok(
    await post(admin, b("/employees"), {
      first_name: "Zara",
      last_name: "Boltwood",
      status: "active",
      joining_date: "2024-01-01",
      monthly_salary: 9000,
      department_id: bDept.id,
      designation_id: bDesig.id,
      national_id_number: "123456789012",
    }),
    201
  );
  bCandidate = ok(await post(admin, b("/employees"), { first_name: "Yusuf", last_name: "Boltcand" }), 201);
  bDoc = ok(
    await admin.agent.post(b(`/employees/${bEmp.id}/documents`)).set("X-CSRF-Token", admin.csrf).field("category", "passport").attach("file", PDF, "passport.pdf"),
    201
  );
  bAsset = ok(await post(admin, b("/assets"), { type: "laptop", brand: "Dell", model: "XPS", serial_number: "BOLT-1", employee_id: bEmp.id, assigned_on: "2026-01-10" }), 201);
  bHoliday = ok(await post(admin, b("/holidays"), { date: "2026-03-05", name: "Bolt day" }), 201);
  ok(await send(admin, "put", b("/attendance"), { entries: [{ employee_id: bEmp.id, date: "2026-03-02", status: "absent" }] }));
  bAdjustment = ok(await post(admin, b(`/payroll/${MONTH}/adjustments`), { employee_id: bEmp.id, kind: "addition", label: "Bolt bonus", amount: 700 }), 201);
  bTemplate = ok(await post(admin, b("/offer-templates"), { name: "Bolt offer" }), 201);
  const exitRes = await post(admin, b(`/employees/${bEmp.id}/exit`), { exit_type: "resignation", notice_date: "2026-11-01", last_working_day: "2026-12-31" });
  bExit = ok(exitRes, 201);
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

test("HR is refused on every URL of a company they aren't linked to", async () => {
  const b = (path = "") => `/api/companies/${B.id}${path}`;
  const reads = [
    b(),
    b("/stats"),
    b("/departments"),
    b("/designations"),
    b("/employees"),
    b(`/employees/${bEmp.id}`),
    b(`/employees/${bEmp.id}/sensitive`),
    b(`/employees/${bEmp.id}/documents`),
    b(`/employees/${bEmp.id}/documents/${bDoc.id}/download`),
    b(`/employees/${bEmp.id}/assets`),
    b(`/employees/${bEmp.id}/exit`),
    b("/assets"),
    b("/assets/summary"),
    b(`/assets/${bAsset.id}`),
    b("/exits"),
    b(`/exits/${bExit.id}`),
    b("/offer-templates"),
    b(`/offer-templates/${bTemplate.id}`),
    b("/offer-letters"),
    b(`/attendance?month=${MONTH}`),
    b("/holidays?year=2026"),
    b("/payroll?year=2026"),
    b(`/payroll/${MONTH}`),
    b(`/payroll/${MONTH}/payslips/${bEmp.id}`),
    b(`/payroll/${MONTH}/export.xlsx`),
    b(`/payroll/${MONTH}/export.pdf`),
    b("/hr-accounts"),
  ];
  for (const url of reads) {
    const res = await hr.agent.get(url);
    assert.equal(res.status, 403, `GET ${url} gave ${res.status}`);
    assert.doesNotMatch(JSON.stringify(res.body ?? "") + (res.text ?? ""), /Zara|Boltwood|BOLT-1|Bolt bonus/, `GET ${url} leaked data`);
  }

  const writes = [
    ["patch", b(), { name: "Hacked" }],
    ["post", b("/employees"), { first_name: "Intruder" }],
    ["patch", b(`/employees/${bEmp.id}`), { first_name: "Hacked" }],
    ["post", b(`/employees/${bCandidate.id}/convert`), { joining_date: "2026-01-01" }],
    ["post", b(`/employees/${bCandidate.id}/not-joined`), {}],
    ["delete", b(`/employees/${bEmp.id}/documents/${bDoc.id}`)],
    ["post", b("/departments"), { name: "X" }],
    ["patch", b(`/departments/${bDept.id}`), { name: "X" }],
    ["delete", b(`/departments/${bDept.id}`)],
    ["patch", b(`/assets/${bAsset.id}`), { brand: "X" }],
    ["post", b(`/assets/${bAsset.id}/return`), { returned_on: "2026-03-01", condition: "good" }],
    ["patch", b(`/exits/${bExit.id}`), { reason: "X" }],
    ["post", b(`/exits/${bExit.id}/cancel`), { reason: "X" }],
    ["put", b("/attendance"), { entries: [{ employee_id: bEmp.id, date: "2026-03-03", status: "present" }] }],
    ["post", b("/holidays"), { date: "2026-03-09", name: "X" }],
    ["delete", b(`/holidays/${bHoliday.id}`)],
    ["post", b(`/payroll/${MONTH}/adjustments`), { employee_id: bEmp.id, kind: "deduction", label: "X", amount: 1 }],
    ["delete", b(`/payroll/${MONTH}/adjustments/${bAdjustment.id}`)],
    ["post", b(`/payroll/${MONTH}/finalize`), {}],
    ["post", b(`/payroll/${MONTH}/reopen`), {}],
    ["patch", b(`/offer-templates/${bTemplate.id}`), { name: "X" }],
    ["put", b("/hr-accounts"), { userIds: [] }],
  ];
  for (const [method, url, body] of writes) {
    const res = await send(hr, method, url, body);
    assert.equal(res.status, 403, `${method.toUpperCase()} ${url} gave ${res.status}`);
  }

  // Nothing at Bolt changed.
  const [[e]] = await pool.query("SELECT first_name, status FROM employees WHERE id = ?", [bEmp.id]);
  assert.deepEqual({ ...e }, { first_name: "Zara", status: "on_notice" });
  const [[c]] = await pool.query("SELECT name FROM companies WHERE id = ?", [B.id]);
  assert.equal(c.name, "Bolt");
});

test("Bolt's records can't be reached through Acme's URLs", async () => {
  const a = (path) => `/api/companies/${A.id}${path}`;
  const notFound = [
    ["get", a(`/employees/${bEmp.id}`)],
    ["get", a(`/employees/${bEmp.id}/sensitive`)],
    ["patch", a(`/employees/${bEmp.id}`), { first_name: "Hacked" }],
    ["post", a(`/employees/${bCandidate.id}/convert`), { joining_date: "2026-01-01" }],
    ["post", a(`/employees/${bCandidate.id}/not-joined`), {}],
    ["get", a(`/employees/${bEmp.id}/documents`)],
    ["get", a(`/employees/${bEmp.id}/documents/${bDoc.id}/download`)],
    ["delete", a(`/employees/${bEmp.id}/documents/${bDoc.id}`)],
    ["get", a(`/employees/${bEmp.id}/assets`)],
    ["post", a(`/employees/${bEmp.id}/exit`), { exit_type: "resignation", notice_date: "2026-11-01", last_working_day: "2026-12-31" }],
    ["get", a(`/assets/${bAsset.id}`)],
    ["patch", a(`/assets/${bAsset.id}`), { brand: "X" }],
    ["post", a(`/assets/${bAsset.id}/return`), { returned_on: "2026-03-01", condition: "good" }],
    ["get", a(`/exits/${bExit.id}`)],
    ["patch", a(`/exits/${bExit.id}`), { reason: "X" }],
    ["post", a(`/exits/${bExit.id}/cancel`), { reason: "X" }],
    ["patch", a(`/departments/${bDept.id}`), { name: "X" }],
    ["delete", a(`/departments/${bDept.id}`)],
    ["patch", a(`/designations/${bDesig.id}`), { name: "X" }],
    ["delete", a(`/holidays/${bHoliday.id}`)],
    ["delete", a(`/payroll/${MONTH}/adjustments/${bAdjustment.id}`)],
    ["get", a(`/payroll/${MONTH}/payslips/${bEmp.id}`)],
    ["get", a(`/offer-templates/${bTemplate.id}`)],
    ["patch", a(`/offer-templates/${bTemplate.id}`), { name: "X" }],
  ];
  for (const [method, url, body] of notFound) {
    const res = method === "get" ? await hr.agent.get(url) : await send(hr, method, url, body);
    assert.ok([403, 404].includes(res.status), `${method.toUpperCase()} ${url} gave ${res.status}`);
    assert.doesNotMatch(JSON.stringify(res.body ?? ""), /Zara|Boltwood|BOLT-1|Bolt bonus|Bolt Finance/, `${method.toUpperCase()} ${url} leaked data`);
  }

  // Still untouched.
  const [[e]] = await pool.query("SELECT first_name FROM employees WHERE id = ?", [bEmp.id]);
  assert.equal(e.first_name, "Zara");
  const [[dept]] = await pool.query("SELECT name FROM departments WHERE id = ?", [bDept.id]);
  assert.equal(dept.name, "Bolt Finance");
  const [[holiday]] = await pool.query("SELECT COUNT(*) AS n FROM company_holidays WHERE id = ?", [bHoliday.id]);
  assert.equal(holiday.n, 1);
  const [[adj]] = await pool.query("SELECT COUNT(*) AS n FROM payroll_adjustments WHERE id = ?", [bAdjustment.id]);
  assert.equal(adj.n, 1);
});

test("Bolt's ids inside Acme requests are rejected", async () => {
  const a = (path) => `/api/companies/${A.id}${path}`;
  const aEmp = ok(await post(hr, a("/employees"), { first_name: "Amir", status: "active", joining_date: "2024-01-01", monthly_salary: 3000 }), 201);

  const rejected = [
    ["post", a("/employees"), { first_name: "X", department_id: bDept.id }],
    ["post", a("/employees"), { first_name: "X", designation_id: bDesig.id }],
    ["post", a("/employees"), { first_name: "X", reporting_manager_id: bEmp.id }],
    ["patch", a(`/employees/${aEmp.id}`), { department_id: bDept.id }],
    ["patch", a(`/employees/${aEmp.id}`), { reporting_manager_id: bEmp.id }],
    ["put", a("/attendance"), { entries: [{ employee_id: bEmp.id, date: "2026-03-03", status: "present" }] }],
    ["post", a(`/payroll/${MONTH}/adjustments`), { employee_id: bEmp.id, kind: "addition", label: "X", amount: 1 }],
    ["post", a("/assets"), { type: "laptop", brand: "X", model: "Y", serial_number: "A-1", employee_id: bEmp.id, assigned_on: "2026-01-10" }],
    ["post", a("/offer-letters"), { employee_id: bEmp.id, template_id: bTemplate.id }],
  ];
  for (const [method, url, body] of rejected) {
    const res = await send(hr, method, url, body);
    assert.ok(res.status >= 400 && res.status < 500, `${method.toUpperCase()} ${url} ${JSON.stringify(body)} gave ${res.status}`);
  }
  const [[att]] = await pool.query("SELECT COUNT(*) AS n FROM attendance WHERE employee_id = ? AND company_id = ?", [bEmp.id, A.id]);
  assert.equal(att.n, 0);
  const [[adj]] = await pool.query("SELECT COUNT(*) AS n FROM payroll_adjustments WHERE employee_id = ? AND company_id = ?", [bEmp.id, A.id]);
  assert.equal(adj.n, 0);
});

test("lists, search and notifications only show the HR's own companies", async () => {
  const a = (path) => `/api/companies/${A.id}${path}`;
  const lists = [
    a("/employees?status=all"),
    a("/employees?q=Zara"),
    a("/departments"),
    a("/designations"),
    a("/assets"),
    a("/exits"),
    a(`/attendance?month=${MONTH}`),
    a("/holidays?year=2026"),
    a(`/payroll/${MONTH}`),
    a("/offer-templates?status=all"),
    a("/offer-letters"),
    "/api/notifications",
    "/api/auth/session",
  ];
  for (const url of lists) {
    const res = await hr.agent.get(url);
    assert.equal(res.status, 200, `GET ${url} gave ${res.status}`);
    assert.doesNotMatch(JSON.stringify(res.body), /Zara|Boltwood|Yusuf|BOLT-1|Bolt /, `GET ${url} showed Bolt's data`);
  }
  const { wb } = await getWorkbook(hr.agent, a(`/payroll/${MONTH}/export.xlsx`));
  assert.doesNotMatch(JSON.stringify(sheetRows(wb.getWorksheet("Payroll"))), /Zara|Boltwood/);

  const session = (await hr.agent.get("/api/auth/session")).body;
  assert.deepEqual(
    session.companies.map((c) => c.id),
    [A.id]
  );
});

test("only the super admin can see or manage all companies and HR accounts", async () => {
  assert.equal((await hr.agent.get("/api/companies")).status, 403);
  assert.equal((await post(hr, "/api/companies", { name: "Mine", code: "MINE" })).status, 403);
  assert.equal((await send(hr, "patch", `/api/companies/${A.id}`, { name: "Renamed" })).status, 403);
  assert.equal((await hr.agent.get("/api/hr-accounts")).status, 403);
  assert.equal((await post(hr, "/api/hr-accounts", { name: "Sneaky", email: "s@test.local", password: PASSWORD, companyIds: [B.id] })).status, 403);
  assert.equal((await hr.agent.get(`/api/companies/${A.id}/hr-accounts`)).status, 403);

  // The super admin sees both.
  const all = ok(await admin.agent.get("/api/companies"));
  assert.deepEqual(all.map((c) => c.code).sort(), ["ACME", "BOLT"]);
  assert.equal((await admin.agent.get(`/api/companies/${B.id}/employees/${bEmp.id}`)).status, 200);
});

test("removing a company from an HR account cuts access at once", async () => {
  const [[{ id: hemaId }]] = await pool.query("SELECT id FROM users WHERE email = 'hema@test.local'");
  ok(await send(admin, "patch", `/api/hr-accounts/${hemaId}`, { companyIds: [] }));
  assert.equal((await hr.agent.get(`/api/companies/${A.id}/employees`)).status, 403);
  // Linking her back restores access.
  ok(await send(admin, "patch", `/api/hr-accounts/${hemaId}`, { companyIds: [A.id] }));
  assert.equal((await hr.agent.get(`/api/companies/${A.id}/employees`)).status, 200);
});
