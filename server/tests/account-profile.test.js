const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD } = require("./helpers");

let app, admin, hr, A, B;
const post = (s, url, body = {}) => s.agent.post(url).set("X-CSRF-Token", s.csrf).send(body);
const patch = (s, url, body = {}) => s.agent.patch(url).set("X-CSRF-Token", s.csrf).send(body);

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local", name: "Owner" });
  admin = await signIn(app, "owner@test.local");
  A = (await post(admin, "/api/companies", { name: "Acme", code: "ACME", city: "Dubai", contact_email: "hi@acme.test" })).body.data;
  B = (await post(admin, "/api/companies", { name: "Bolt", code: "BOLT" })).body.data;
  await post(admin, "/api/companies", { name: "Cobalt", code: "COB" });
  await post(admin, "/api/hr-accounts", { name: "Hema", email: "hema@test.local", password: PASSWORD, companyIds: [A.id, B.id] });
  hr = await signIn(app, "hema@test.local");
  await post(hr, `/api/companies/${A.id}/employees`, { first_name: "Ann", status: "active", joining_date: "2026-01-05" });
  await post(hr, `/api/companies/${A.id}/employees`, { first_name: "Cid", status: "candidate" });
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

test("HR sees their own details and only their companies", async () => {
  const res = await hr.agent.get("/api/auth/profile");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const { user, companies } = res.body.data;
  assert.equal(user.name, "Hema");
  assert.equal(user.email, "hema@test.local");
  assert.equal(user.role, "hr");
  assert.equal(user.added_by, "Owner");
  assert.equal(user.password_hash, undefined);
  assert.deepEqual(companies.map((c) => c.code), ["ACME", "BOLT"]);
  const acme = companies.find((c) => c.code === "ACME");
  assert.equal(acme.city, "Dubai");
  assert.equal(acme.contact_email, "hi@acme.test");
  assert.equal(acme.employees, 1, "candidates are not counted");
  assert.equal(acme.hr_count, 1);
  assert.ok(Array.isArray(acme.weekly_off_days));
});

test("HR can't edit company details; the super admin can", async () => {
  assert.equal((await patch(hr, `/api/companies/${A.id}`, { city: "Sharjah" })).status, 403);
  assert.equal((await patch(admin, `/api/companies/${A.id}`, { city: "Sharjah" })).status, 200);
  const res = await hr.agent.get("/api/auth/profile");
  assert.equal(res.body.data.companies.find((c) => c.id === A.id).city, "Sharjah");
});

test("The super admin sees every active company; signed-out gets 401", async () => {
  const res = await admin.agent.get("/api/auth/profile");
  assert.equal(res.body.data.user.role, "super_admin");
  assert.equal(res.body.data.companies.length, 3);
  const { request } = require("./helpers");
  assert.equal((await request(app).get("/api/auth/profile")).status, 401);
});
