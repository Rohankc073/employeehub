const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD } = require("./helpers");

let app, admin, hrA, A, B;

const post = (s, url, body) => s.agent.post(url).set("X-CSRF-Token", s.csrf).send(body);
const patch = (s, url, body) => s.agent.patch(url).set("X-CSRF-Token", s.csrf).send(body);
const del = (s, url) => s.agent.delete(url).set("X-CSRF-Token", s.csrf);

const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local" });
  admin = await signIn(app, "owner@test.local");
  A = (await post(admin, "/api/companies", { name: "Acme", code: "ACME", weekly_off_days: ["SAT", "SUN"] })).body.data;
  B = (await post(admin, "/api/companies", { name: "Bolt", code: "BOLT" })).body.data;
  await post(admin, "/api/hr-accounts", { name: "Hema", email: "hema@test.local", password: PASSWORD, companyIds: [A.id] });
  hrA = await signIn(app, "hema@test.local");
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

let candidate, employee, dept, desig;

test("departments and designations are per company", async () => {
  dept = (await post(hrA, `/api/companies/${A.id}/departments`, { name: "Sales" })).body.data;
  desig = (await post(hrA, `/api/companies/${A.id}/designations`, { name: "Sales Executive" })).body.data;
  assert.ok(dept.id && desig.id);
  const dup = await post(hrA, `/api/companies/${A.id}/departments`, { name: "Sales" });
  assert.equal(dup.status, 409);
  // Same name in another company is fine.
  const other = await post(admin, `/api/companies/${B.id}/departments`, { name: "Sales" });
  assert.equal(other.status, 201);
});

test("HR adds a candidate with a planned salary; no employee ID yet", async () => {
  const res = await post(hrA, `/api/companies/${A.id}/employees`, {
    first_name: "Rohan",
    last_name: "Mehta",
    phone: "+91 98765 43210",
    personal_email: "Rohan@Example.com",
    department_id: dept.id,
    designation_id: desig.id,
    expected_joining_date: "2026-11-01",
    nationality: "in",
    monthly_salary: "8500",
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  candidate = res.body.data;
  assert.equal(candidate.status, "candidate");
  assert.equal(candidate.employee_code, null);
  assert.equal(candidate.full_name, "Rohan Mehta");
  assert.equal(candidate.personal_email, "rohan@example.com");
  assert.deepEqual(candidate.weekly_off_days, ["SAT", "SUN"]);

  assert.equal(candidate.nationality, "IN");
  assert.equal(Number(candidate.monthly_salary), 8500);
  assert.equal(candidate.salary_currency, "AED");
});

test("converting a candidate assigns the next employee ID", async () => {
  const res = await post(hrA, `/api/companies/${A.id}/employees/${candidate.id}/convert`, { joining_date: "2026-11-03" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.status, "active");
  assert.equal(res.body.data.employee_code, "ACME-0001");

  const again = await post(hrA, `/api/companies/${A.id}/employees/${candidate.id}/convert`, { joining_date: "2026-11-03" });
  assert.equal(again.status, 400);
});

test("adding an existing employee directly needs a joining date and gets the next ID", async () => {
  const missing = await post(hrA, `/api/companies/${A.id}/employees`, { first_name: "Asha", status: "active" });
  assert.equal(missing.status, 422);
  assert.ok(missing.body.error.details.fields.joining_date);

  const res = await post(hrA, `/api/companies/${A.id}/employees`, {
    first_name: "Asha",
    last_name: "Rao",
    status: "active",
    joining_date: "2024-04-01",
    reporting_manager_id: candidate.id,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  employee = res.body.data;
  assert.equal(employee.employee_code, "ACME-0002");
  assert.equal(employee.manager_name, "Rohan Mehta");
});

test("duplicate employee ID is refused", async () => {
  const res = await patch(hrA, `/api/companies/${A.id}/employees/${employee.id}`, { employee_code: "ACME-0001" });
  assert.equal(res.status, 409);
});

test("references from another company are refused", async () => {
  const [[bDept]] = await pool.query("SELECT id FROM departments WHERE company_id = ?", [B.id]);
  const res = await patch(hrA, `/api/companies/${A.id}/employees/${employee.id}`, { department_id: bDept.id });
  assert.equal(res.status, 400);
  const self = await patch(hrA, `/api/companies/${A.id}/employees/${employee.id}`, { reporting_manager_id: employee.id });
  assert.equal(self.status, 400);
});

test("home-country ID is encrypted at rest and masked; passport is validated", async () => {
  const bad = await patch(hrA, `/api/companies/${A.id}/employees/${employee.id}`, { passport_number: "A", national_id_number: "!!" });
  assert.equal(bad.status, 422);
  assert.ok(bad.body.error.details.fields.passport_number && bad.body.error.details.fields.national_id_number);

  const res = await patch(hrA, `/api/companies/${A.id}/employees/${employee.id}`, {
    nationality: "NP",
    national_id_number: "27-01-75-12345",
    passport_number: "pa1234567",
    passport_expiry: inDays(20),
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  assert.equal(d.national_id_masked, "•••• 2345");
  assert.equal(d.passport_number, "PA1234567");
  assert.equal(d.emirates_id_number, undefined);
  assert.equal(d.national_id_enc, undefined);
  assert.ok(!JSON.stringify(d).includes("270175"));

  const [[raw]] = await pool.query("SELECT national_id_enc FROM employees WHERE id = ?", [employee.id]);
  assert.ok(raw.national_id_enc.startsWith("v1."));

  const s = await hrA.agent.get(`/api/companies/${A.id}/employees/${employee.id}/sensitive`);
  assert.equal(s.body.data.national_id_number, "270175" + "12345");
  const [[log]] = await pool.query("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'view_sensitive' AND entity_id = ?", [employee.id]);
  assert.equal(log.n, 1);
  const [[upd]] = await pool.query("SELECT changes FROM audit_logs WHERE action = 'update' AND entity_id = ? ORDER BY id DESC LIMIT 1", [employee.id]);
  assert.ok(!JSON.stringify(upd.changes).includes("270175"));
});

test("salary is a single monthly figure in AED", async () => {
  let res = await patch(hrA, `/api/companies/${A.id}/employees/${employee.id}`, { monthly_salary: 12000 });
  assert.equal(Number(res.body.data.monthly_salary), 12000);
  res = await patch(hrA, `/api/companies/${A.id}/employees/${employee.id}`, { monthly_salary: -1 });
  assert.equal(res.status, 422);
  res = await patch(hrA, `/api/companies/${A.id}/employees/${employee.id}`, { monthly_salary: "" });
  assert.equal(res.body.data.monthly_salary, null);
});

test("stats list passports expiring within 60 days", async () => {
  const res = await hrA.agent.get(`/api/companies/${A.id}/stats`);
  const docs = res.body.data.expiring_documents.map((d) => d.document);
  assert.deepEqual(docs, ["passport"]);
});

test("weekly off can be overridden per person and reset to the company default", async () => {
  let res = await patch(hrA, `/api/companies/${A.id}/employees/${employee.id}`, { weekly_off_override: ["SUN"] });
  assert.deepEqual(res.body.data.weekly_off_days, ["SUN"]);
  res = await patch(hrA, `/api/companies/${A.id}/employees/${employee.id}`, { weekly_off_override: null });
  assert.equal(res.body.data.weekly_off_override, null);
  assert.deepEqual(res.body.data.weekly_off_days, ["SAT", "SUN"]);
});

test("employee list filters by status group, search and department", async () => {
  await post(hrA, `/api/companies/${A.id}/employees`, { first_name: "Rohan", last_name: "Verma" });
  const current = await hrA.agent.get(`/api/companies/${A.id}/employees?status=current`);
  assert.equal(current.body.meta.total, 2);
  const cands = await hrA.agent.get(`/api/companies/${A.id}/employees?status=candidates`);
  assert.equal(cands.body.meta.total, 1);
  const rohans = await hrA.agent.get(`/api/companies/${A.id}/employees?status=all&q=rohan`);
  assert.equal(rohans.body.meta.total, 2);
  const nepali = await hrA.agent.get(`/api/companies/${A.id}/employees?status=all&nationality=np`);
  assert.equal(nepali.body.meta.total, 1);
  const byPassport = await hrA.agent.get(`/api/companies/${A.id}/employees?status=all&q=PA12345`);
  assert.equal(byPassport.body.meta.total, 1);
  const byDept = await hrA.agent.get(`/api/companies/${A.id}/employees?departmentId=${dept.id}`);
  assert.equal(byDept.body.meta.total, 1);
});

test("HR cannot reach another company's employees", async () => {
  const bEmp = (await post(admin, `/api/companies/${B.id}/employees`, { first_name: "Secret" })).body.data;
  await hrA.agent.get(`/api/companies/${B.id}/employees`).expect(403);
  await hrA.agent.get(`/api/companies/${B.id}/employees/${bEmp.id}`).expect(403);
  // Asking for B's employee through A's URL finds nothing.
  await hrA.agent.get(`/api/companies/${A.id}/employees/${bEmp.id}`).expect(404);
  await hrA.agent.get(`/api/companies/${B.id}/stats`).expect(403);
});

test("documents: real PDFs upload, disguised files are refused, downloads are scoped", async () => {
  const base = `/api/companies/${A.id}/employees/${employee.id}/documents`;
  const ok = await hrA.agent.post(base).set("X-CSRF-Token", hrA.csrf).field("category", "passport").attach("file", PDF, "passport.pdf");
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.data.mime_type, "application/pdf");

  const fake = await hrA.agent.post(base).set("X-CSRF-Token", hrA.csrf).attach("file", Buffer.from("<script>alert(1)</script>"), "evil.pdf");
  assert.equal(fake.status, 415);

  const img = await hrA.agent.post(base).set("X-CSRF-Token", hrA.csrf).field("category", "photo").attach("file", PNG, "photo.png");
  assert.equal(img.status, 201);

  const noToken = await hrA.agent.post(base).attach("file", PDF, "x.pdf");
  assert.equal(noToken.status, 403);

  const dl = await hrA.agent.get(`${base}/${ok.body.data.id}/download`).buffer(true).parse((res, cb) => {
    const chunks = [];
    res.on("data", (c) => chunks.push(c));
    res.on("end", () => cb(null, Buffer.concat(chunks)));
  });
  assert.equal(dl.status, 200);
  assert.match(dl.headers["content-disposition"], /attachment/);
  assert.ok(dl.body.equals(PDF));

  // Same document id via another employee's URL is not found.
  await hrA.agent.get(`/api/companies/${A.id}/employees/${candidate.id}/documents/${ok.body.data.id}/download`).expect(404);

  await del(hrA, `${base}/${ok.body.data.id}`).expect(204);
  const list = await hrA.agent.get(base);
  assert.equal(list.body.data.length, 1);
});

test("candidate marked as not joined moves to former", async () => {
  const c = (await post(hrA, `/api/companies/${A.id}/employees`, { first_name: "Neel" })).body.data;
  const res = await post(hrA, `/api/companies/${A.id}/employees/${c.id}/not-joined`, { reason: "Took another offer" });
  assert.equal(res.body.data.status, "not_joined");
  assert.match(res.body.data.notes, /another offer/);
  const former = await hrA.agent.get(`/api/companies/${A.id}/employees?status=former`);
  assert.equal(former.body.meta.total, 1);
});

test("stats summarise the company", async () => {
  const res = await hrA.agent.get(`/api/companies/${A.id}/stats`);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.headcount, 2);
  assert.equal(res.body.data.candidates, 1);
  assert.ok(Array.isArray(res.body.data.by_department));
});

test("departments in use cannot be deleted", async () => {
  const res = await del(hrA, `/api/companies/${A.id}/departments/${dept.id}`);
  assert.equal(res.status, 409);
});
