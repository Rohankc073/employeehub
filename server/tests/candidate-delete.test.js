const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const env = require("../src/config/env");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD } = require("./helpers");

let app, admin, hr, otherHr, A;
const post = (s, url, body = {}) => s.agent.post(url).set("X-CSRF-Token", s.csrf).send(body);
const del = (s, url) => s.agent.delete(url).set("X-CSRF-Token", s.csrf);
const emp = (path = "") => `/api/companies/${A.id}/employees${path}`;

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local" });
  admin = await signIn(app, "owner@test.local");
  A = (await post(admin, "/api/companies", { name: "Acme", code: "ACME" })).body.data;
  const B = (await post(admin, "/api/companies", { name: "Bolt", code: "BOLT" })).body.data;
  await post(admin, "/api/hr-accounts", { name: "Hema", email: "hema@test.local", password: PASSWORD, companyIds: [A.id] });
  await post(admin, "/api/hr-accounts", { name: "Omar", email: "omar@test.local", password: PASSWORD, companyIds: [B.id] });
  hr = await signIn(app, "hema@test.local");
  otherHr = await signIn(app, "omar@test.local");
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

test("HR can delete a candidate, with their documents and files", async () => {
  const cand = (await post(hr, emp(), { first_name: "Sara", status: "candidate", expected_joining_date: "2027-01-05" })).body.data;
  const pdf = Buffer.from("%PDF-1.4\n%%EOF");
  const up = await hr.agent.post(emp(`/${cand.id}/documents`)).set("X-CSRF-Token", hr.csrf).field("category", "passport").attach("file", pdf, "p.pdf");
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const [[doc]] = await pool.query("SELECT storage_key FROM employee_documents WHERE employee_id = ?", [cand.id]);
  const file = path.resolve(env.uploadDir, doc.storage_key);
  assert.ok(fs.existsSync(file));

  // Another company's HR can't.
  assert.equal((await del(otherHr, emp(`/${cand.id}`))).status, 403);

  await del(hr, emp(`/${cand.id}`)).expect(204);
  assert.equal((await hr.agent.get(emp(`/${cand.id}`))).status, 404);
  const [[left]] = await pool.query("SELECT COUNT(*) AS n FROM employee_documents WHERE employee_id = ?", [cand.id]);
  assert.equal(Number(left.n), 0);
  assert.ok(!fs.existsSync(file), "the uploaded file is removed");
  const [[log]] = await pool.query("SELECT action, entity_type, summary FROM audit_logs WHERE entity_id = ? AND action = 'delete'", [cand.id]);
  assert.equal(log.entity_type, "candidate");
  assert.match(log.summary, /Sara/);

  // Someone marked "did not join" can be deleted too.
  const gone = (await post(hr, emp(), { first_name: "Ravi", status: "candidate" })).body.data;
  await post(hr, emp(`/${gone.id}/not-joined`), { reason: "Took another offer" }).expect(200);
  await del(hr, emp(`/${gone.id}`)).expect(204);
});

test("people who have joined can't be deleted", async () => {
  const worker = (await post(hr, emp(), { first_name: "Asha", status: "active", joining_date: "2026-01-01" })).body.data;
  const res = await del(hr, emp(`/${worker.id}`));
  assert.equal(res.status, 400);
  assert.match(res.body.error.message, /Only candidates can be deleted/);
  assert.equal((await hr.agent.get(emp(`/${worker.id}`))).status, 200);
  assert.equal((await del(hr, emp("/999999"))).status, 404);
});
