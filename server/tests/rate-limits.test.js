// Rate limits with 200+ HR accounts, many of whom may reach the server from one shared office
// IP (NAT, VPN). Normal use must never be blocked; password guessing still must be.
// Other test files switch the limits off; this one turns them on.
process.env.RATE_LIMITS = "on";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { resetDb, createUser, createApp, pool, PASSWORD } = require("./helpers");

let app;
const HRS = 70;

before(async () => {
  await resetDb();
  app = createApp();
  for (let i = 0; i < HRS; i++) await createUser({ email: `hr${i}@test.local`, role: "hr", name: `HR ${i}` });
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

test("many HRs signing in from one shared IP are all let in", async () => {
  for (let i = 0; i < HRS; i++) {
    const res = await request(app).post("/api/auth/login").send({ email: `hr${i}@test.local`, password: PASSWORD });
    assert.equal(res.status, 200, `HR ${i} was refused: ${res.status} ${JSON.stringify(res.body)}`);
  }
});

test("a burst of HRs signing in at the same moment from one IP all get in", async () => {
  // All requests are in flight together, so a limiter that counts on arrival (and only
  // forgives successes once they finish) would refuse most of them.
  const results = await Promise.all(
    Array.from({ length: HRS }, (_, i) => request(app).post("/api/auth/login").send({ email: `hr${i}@test.local`, password: PASSWORD }))
  );
  const refused = results.filter((r) => r.status !== 200);
  assert.equal(refused.length, 0, `${refused.length} of ${HRS} were refused, e.g. ${refused[0]?.status} ${JSON.stringify(refused[0]?.body)}`);
});

test("a morning rush of page loads from one IP isn't blocked", async () => {
  // Each page load asks for the session before sign-in (a 401). 200+ people opening the app
  // in the same minute behind one IP must not trip the signed-out limit.
  for (let i = 0; i < 450; i++) {
    const res = await request(app).get("/api/auth/session");
    assert.equal(res.status, 401, `page load ${i} gave ${res.status}`);
  }
});

test("guessing passwords from one IP is still stopped", async () => {
  let blocked = 0;
  for (let i = 0; i < 70; i++) {
    // Different made-up emails, so the per-account lockout doesn't kick in first.
    const res = await request(app).post("/api/auth/login").send({ email: `guess${i}@test.local`, password: "Wrong-Passw0rd" });
    if (res.status === 429) blocked++;
    else assert.equal(res.status, 401);
  }
  assert.ok(blocked >= 15, `only ${blocked} of 70 guesses were blocked`);
});
