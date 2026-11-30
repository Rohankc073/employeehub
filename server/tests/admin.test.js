const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD } = require("./helpers");

let app, admin, companyA, companyB;

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local" });
  admin = await signIn(app, "owner@test.local");
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

const post = (s, url, body) => s.agent.post(url).set("X-CSRF-Token", s.csrf).send(body);
const patch = (s, url, body) => s.agent.patch(url).set("X-CSRF-Token", s.csrf).send(body);

test("super admin creates companies; code is upper-cased and colour assigned", async () => {
  const a = await post(admin, "/api/companies", { name: "Acme Traders", code: "acme", weekly_off_days: ["SAT", "SUN"] });
  assert.equal(a.status, 201, JSON.stringify(a.body));
  assert.equal(a.body.data.code, "ACME");
  assert.deepEqual(a.body.data.weekly_off_days, ["SAT", "SUN"]);
  assert.match(a.body.data.color, /^#[0-9A-F]{6}$/i);
  companyA = a.body.data;

  const b = await post(admin, "/api/companies", { name: "Bolt Logistics", code: "BOLT" });
  assert.equal(b.status, 201);
  assert.deepEqual(b.body.data.weekly_off_days, ["SUN"]);
  companyB = b.body.data;
});

test("duplicate company code is a clear conflict", async () => {
  const res = await post(admin, "/api/companies", { name: "Another Acme", code: "ACME" });
  assert.equal(res.status, 409);
  assert.match(res.body.error.message, /ACME/);
});

test("company validation reports each field", async () => {
  const res = await post(admin, "/api/companies", { name: "", code: "has space", weekly_off_days: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] });
  assert.equal(res.status, 422);
  const f = res.body.error.details.fields;
  assert.ok(f.name && f.code && f.weekly_off_days);
});

test("company list is paginated and searchable", async () => {
  for (let i = 1; i <= 25; i++) await post(admin, "/api/companies", { name: `Filler ${i}`, code: `F${i}` });
  const p1 = await admin.agent.get("/api/companies?pageSize=10&page=1&sort=name");
  assert.equal(p1.body.data.length, 10);
  assert.equal(p1.body.meta.total, 27);
  assert.equal(p1.body.meta.totalPages, 3);

  const s = await admin.agent.get("/api/companies?q=bolt");
  assert.equal(s.body.meta.total, 1);
  assert.equal(s.body.data[0].code, "BOLT");

  const tooBig = await admin.agent.get("/api/companies?pageSize=5000");
  assert.equal(tooBig.status, 422);
});

test("LIKE wildcards in search are matched literally", async () => {
  const res = await admin.agent.get("/api/companies?q=%25");
  assert.equal(res.body.meta.total, 0);
});

test("HR account sees only linked companies", async () => {
  const res = await post(admin, "/api/hr-accounts", {
    name: "Hema HR",
    email: "hema@test.local",
    password: PASSWORD,
    companyIds: [companyA.id],
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body.data.companies.map((c) => c.code), ["ACME"]);

  const hr = await signIn(app, "hema@test.local");
  assert.deepEqual(hr.body.companies.map((c) => c.code), ["ACME"]);

  await hr.agent.get(`/api/companies/${companyA.id}`).expect(200);
  await hr.agent.get(`/api/companies/${companyB.id}`).expect(403);
});

test("HR cannot use admin endpoints", async () => {
  const hr = await signIn(app, "hema@test.local");
  await hr.agent.get("/api/companies").expect(403);
  await hr.agent.get("/api/hr-accounts").expect(403);
  await post(hr, "/api/companies", { name: "Sneaky", code: "SNK" }).expect(403);
  await patch(hr, `/api/companies/${companyA.id}`, { name: "Renamed" }).expect(403);
});

test("one email cannot be used for two accounts", async () => {
  const res = await post(admin, "/api/hr-accounts", { name: "Dup", email: "HEMA@test.local", password: PASSWORD });
  assert.equal(res.status, 409);
});

test("a company's HRs can be picked from existing accounts or created new", async () => {
  const c = await post(admin, "/api/companies", { name: "Cedar Foods", code: "CEDAR" });
  const companyId = c.body.data.id;
  const hema = (await admin.agent.get("/api/hr-accounts?q=hema")).body.data[0];

  // Share an existing HR: Hema keeps ACME and gains CEDAR.
  const put = (userIds) => s(admin.agent.put(`/api/companies/${companyId}/hr-accounts`), userIds);
  const s = (req, userIds) => req.set("X-CSRF-Token", admin.csrf).send({ userIds });
  let res = await put([hema.id]);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.data.map((u) => u.email), ["hema@test.local"]);
  const hemaNow = (await admin.agent.get(`/api/hr-accounts/${hema.id}`)).body.data;
  assert.deepEqual(hemaNow.companies.map((x) => x.code).sort(), ["ACME", "CEDAR"]);

  // Create a new HR straight into the company.
  const created = await post(admin, "/api/hr-accounts", { name: "Nadia New", email: "nadia@test.local", password: PASSWORD, companyIds: [companyId] });
  assert.equal(created.status, 201);
  const list = await admin.agent.get(`/api/companies/${companyId}/hr-accounts`);
  assert.deepEqual(list.body.data.map((u) => u.name), ["Hema HR", "Nadia New"]);

  // Unlinking from this company leaves Hema's other company alone.
  res = await put([created.body.data.id]);
  assert.deepEqual(res.body.data.map((u) => u.name), ["Nadia New"]);
  const hemaAfter = (await admin.agent.get(`/api/hr-accounts/${hema.id}`)).body.data;
  assert.deepEqual(hemaAfter.companies.map((x) => x.code), ["ACME"]);

  // Bad ids and non-admins are refused.
  assert.equal((await put([999999])).status, 400);
  const hr = await signIn(app, "hema@test.local");
  await hr.agent.get(`/api/companies/${companyId}/hr-accounts`).expect(403);
});

test("updating companies takes effect on the HR's next request", async () => {
  const hr = await signIn(app, "hema@test.local");
  const [[{ id }]] = await pool.query("SELECT id FROM users WHERE email = 'hema@test.local'");
  await patch(admin, `/api/hr-accounts/${id}`, { companyIds: [companyA.id, companyB.id] }).expect(200);
  await hr.agent.get(`/api/companies/${companyB.id}`).expect(200);
});

test("archived companies drop out of an HR's access", async () => {
  const hr = await signIn(app, "hema@test.local");
  await post(admin, `/api/companies/${companyB.id}/status`, { status: "archived" }).expect(200);
  await hr.agent.get(`/api/companies/${companyB.id}`).expect(403);
  await post(admin, `/api/companies/${companyB.id}/status`, { status: "active" }).expect(200);
});

test("disabling an HR account ends their session immediately", async () => {
  const hr = await signIn(app, "hema@test.local");
  const [[{ id }]] = await pool.query("SELECT id FROM users WHERE email = 'hema@test.local'");
  await post(admin, `/api/hr-accounts/${id}/status`, { status: "disabled" }).expect(200);
  await hr.agent.get("/api/auth/session").expect(401);
  await post(admin, `/api/hr-accounts/${id}/status`, { status: "active" }).expect(200);
});

test("password reset signs the HR out and the new password works", async () => {
  const hr = await signIn(app, "hema@test.local");
  const [[{ id }]] = await pool.query("SELECT id FROM users WHERE email = 'hema@test.local'");
  await new Promise((r) => setTimeout(r, 1100));
  await post(admin, `/api/hr-accounts/${id}/reset-password`, { password: "Reset-Pass-77" }).expect(200);
  await hr.agent.get("/api/auth/session").expect(401);
  await signIn(app, "hema@test.local", "Reset-Pass-77");
});

test("non-numeric ids return 404, not a server error", async () => {
  await admin.agent.get("/api/companies/abc").expect(404);
  await admin.agent.get("/api/hr-accounts/1;DROP").expect(404);
});

test("every admin change is in the audit log", async () => {
  const [rows] = await pool.query("SELECT action, entity_type FROM audit_logs WHERE entity_type IN ('company','hr_account')");
  const actions = new Set(rows.map((r) => `${r.entity_type}:${r.action}`));
  for (const a of ["company:create", "company:archive", "company:restore", "hr_account:create", "hr_account:update", "hr_account:disable", "hr_account:reset_password", "company:set_hr"]) {
    assert.ok(actions.has(a), `missing ${a}`);
  }
});
