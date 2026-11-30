const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD, request } = require("./helpers");

let app;

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local" });
  await createUser({ email: "off@test.local", status: "disabled" });
  await createUser({ email: "lock@test.local" });
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

test("rejects wrong password with a generic message", async () => {
  const res = await request(app).post("/api/auth/login").send({ email: "owner@test.local", password: "nope" });
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, "INVALID_CREDENTIALS");
});

test("unknown email gets the same response as wrong password", async () => {
  const res = await request(app).post("/api/auth/login").send({ email: "ghost@test.local", password: "nope" });
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, "INVALID_CREDENTIALS");
});

test("validates the login body", async () => {
  const res = await request(app).post("/api/auth/login").send({ email: "not-an-email" });
  assert.equal(res.status, 422);
  assert.ok(res.body.error.details.fields.email);
  assert.ok(res.body.error.details.fields.password);
});

test("login without JSON content type is refused", async () => {
  const res = await request(app).post("/api/auth/login").type("form").send("email=a@b.c&password=x");
  assert.equal(res.status, 415);
});

test("signs in, reads the session, and signs out", async () => {
  const { agent, body } = await signIn(app, "owner@test.local");
  assert.equal(body.user.role, "super_admin");
  assert.ok(body.csrfToken);
  assert.equal(body.user.password_hash, undefined);

  const s = await agent.get("/api/auth/session");
  assert.equal(s.status, 200);
  assert.equal(s.body.user.email, "owner@test.local");

  await agent.post("/api/auth/logout").set("X-CSRF-Token", body.csrfToken).expect(204);
  await agent.get("/api/auth/session").expect(401);
});

test("state-changing requests need the CSRF token", async () => {
  const { agent } = await signIn(app, "owner@test.local");
  const res = await agent.post("/api/auth/change-password").send({ currentPassword: PASSWORD, newPassword: "Another-Pass1" });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, "CSRF_FAILED");
});

test("disabled accounts cannot sign in", async () => {
  const res = await request(app).post("/api/auth/login").send({ email: "off@test.local", password: PASSWORD });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, "ACCOUNT_DISABLED");
});

test("locks the account after 5 failed attempts", async () => {
  for (let i = 0; i < 5; i++) {
    await request(app).post("/api/auth/login").send({ email: "lock@test.local", password: "wrong" });
  }
  const res = await request(app).post("/api/auth/login").send({ email: "lock@test.local", password: PASSWORD });
  assert.equal(res.status, 423);
  assert.equal(res.body.error.code, "ACCOUNT_LOCKED");
});

test("changing password signs out other sessions", async () => {
  const a = await signIn(app, "owner@test.local");
  const b = await signIn(app, "owner@test.local");

  // Wait past the 1-second DATETIME precision so the change is strictly newer than b's login.
  await new Promise((r) => setTimeout(r, 1100));
  await a.agent
    .post("/api/auth/change-password")
    .set("X-CSRF-Token", a.csrf)
    .send({ currentPassword: PASSWORD, newPassword: "Brand-New-Pass9" })
    .expect(200);

  await a.agent.get("/api/auth/session").expect(200);
  await b.agent.get("/api/auth/session").expect(401);
});

test("weak new passwords are rejected", async () => {
  const { agent, csrf } = await signIn(app, "lock@test.local").catch(() => signIn(app, "owner@test.local", "Brand-New-Pass9"));
  const res = await agent.post("/api/auth/change-password").set("X-CSRF-Token", csrf).send({ currentPassword: "x", newPassword: "short" });
  assert.equal(res.status, 422);
});

test("health endpoints respond", async () => {
  await request(app).get("/api/health/live").expect(200);
  const res = await request(app).get("/api/health/ready");
  assert.equal(res.body.db, "ok");
});
