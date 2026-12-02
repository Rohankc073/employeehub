// Many HRs working on the same company at the same moment (found by the 1000-user load test):
// simultaneous saves must all succeed (no deadlock errors), and an attendance save can never
// land in a month after its payroll has been finalised.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD } = require("./helpers");

let app, admin, hrs, A, people;
const MONTH = "2026-03";

const send = (s, method, url, body) => s.agent[method](url).set("X-CSRF-Token", s.csrf).send(body);
const days = (n) => Array.from({ length: n }, (_, i) => `${MONTH}-${String(i + 2).padStart(2, "0")}`);

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local" });
  admin = await signIn(app, "owner@test.local");
  A = (await send(admin, "post", "/api/companies", { name: "Acme", code: "ACME", weekly_off_days: [] })).body.data;
  hrs = [];
  for (let i = 1; i <= 4; i++) {
    await send(admin, "post", "/api/hr-accounts", { name: `HR ${i}`, email: `hr${i}@test.local`, password: PASSWORD, companyIds: [A.id] });
    hrs.push(await signIn(app, `hr${i}@test.local`));
  }
  people = [];
  for (let i = 0; i < 30; i++) {
    const res = await send(admin, "post", `/api/companies/${A.id}/employees`, { first_name: `P${i}`, status: "active", joining_date: "2024-01-01", monthly_salary: 3000 });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    people.push(res.body.data.id);
  }
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

test("many HRs saving the same month at once all succeed", async () => {
  const saves = [];
  for (let round = 0; round < 10; round++) {
    for (const [h, hr] of hrs.entries()) {
      // Overlapping batches, new rows and updates mixed, in different orders.
      const ids = round % 2 ? [...people].reverse() : people;
      const entries = ids.slice(h * 5, h * 5 + 15).flatMap((id) => days(3).map((date) => ({ employee_id: id, date, status: (round + h) % 2 ? "present" : "absent" })));
      saves.push(send(hr, "put", `/api/companies/${A.id}/attendance`, { entries }));
    }
  }
  const results = await Promise.all(saves);
  assert.deepEqual([...new Set(results.map((r) => r.status))], [200], JSON.stringify(results.find((r) => r.status !== 200)?.body));
});

test("an attendance save can't slip into a month while it is being finalised", async () => {
  const entries = (status) => people.map((id) => ({ employee_id: id, date: `${MONTH}-20`, status }));
  const racing = [];
  for (let i = 0; i < 12; i++) racing.push(send(hrs[i % 4], "put", `/api/companies/${A.id}/attendance`, { entries: entries(i % 2 ? "present" : "absent") }));
  racing.splice(6, 0, send(admin, "post", `/api/companies/${A.id}/payroll/${MONTH}/finalize`, {}));
  const results = await Promise.all(racing);
  for (const r of results) assert.ok([200, 409].includes(r.status), `${r.status} ${JSON.stringify(r.body)}`);
  assert.equal(results[6].status, 200, JSON.stringify(results[6].body));

  // The frozen payroll must match the attendance exactly: nothing was saved after it.
  const [marks] = await pool.query(
    "SELECT employee_id, SUM(status = 'present') AS present, SUM(status = 'absent') AS absent FROM attendance WHERE company_id = ? AND date BETWEEN ? AND ? GROUP BY employee_id",
    [A.id, `${MONTH}-01`, `${MONTH}-31`]
  );
  const [items] = await pool.query("SELECT employee_id, present_days, absent_days FROM payroll_items WHERE company_id = ?", [A.id]);
  const byId = new Map(items.map((i) => [i.employee_id, i]));
  for (const m of marks) {
    const i = byId.get(m.employee_id);
    assert.equal(Number(i.present_days), Number(m.present), `present days of ${m.employee_id}`);
    assert.equal(Number(i.absent_days), Number(m.absent), `absent days of ${m.employee_id}`);
  }
  // And it stays locked.
  const late = await send(hrs[0], "put", `/api/companies/${A.id}/attendance`, { entries: entries("present") });
  assert.equal(late.status, 409);
});

test("an HR linked to hundreds of companies gets exactly those companies", async () => {
  const [r] = await pool.query("INSERT INTO users (name, email, password_hash, role) SELECT 'Wide', 'wide@test.local', password_hash, 'hr' FROM users WHERE email = 'hr1@test.local'");
  const userId = r.insertId;
  const rows = Array.from({ length: 300 }, (_, i) => [`Co ${i}`, `C${String(i).padStart(3, "0")}`]);
  await pool.query("INSERT INTO companies (name, code) VALUES ?", [rows]);
  const [linked] = await pool.query("SELECT id FROM companies WHERE code LIKE 'C%' ORDER BY id");
  await pool.query("INSERT INTO user_companies (user_id, company_id) VALUES ?", [linked.map((c) => [userId, c.id])]);

  const wide = await signIn(app, "wide@test.local");
  assert.equal(wide.body.companies.length, 300);
  assert.equal((await wide.agent.get(`/api/companies/${linked.at(-1).id}/stats`)).status, 200);
  assert.equal((await wide.agent.get(`/api/companies/${linked[0].id}/stats`)).status, 200);
  assert.equal((await wide.agent.get(`/api/companies/${A.id}/stats`)).status, 403);
});
