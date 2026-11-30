const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD } = require("./helpers");

let app, admin, hr, A, B, emp, emp2, candidate, laptop, phone;

const post = (s, url, body) => s.agent.post(url).set("X-CSRF-Token", s.csrf).send(body);
const patch = (s, url, body) => s.agent.patch(url).set("X-CSRF-Token", s.csrf).send(body);

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local" });
  admin = await signIn(app, "owner@test.local");
  A = (await post(admin, "/api/companies", { name: "Acme", code: "ACME" })).body.data;
  B = (await post(admin, "/api/companies", { name: "Bolt", code: "BOLT" })).body.data;
  await post(admin, "/api/hr-accounts", { name: "Hema", email: "hema@test.local", password: PASSWORD, companyIds: [A.id] });
  hr = await signIn(app, "hema@test.local");
  const base = `/api/companies/${A.id}/employees`;
  emp = (await post(hr, base, { first_name: "Rohan", last_name: "Mehta", status: "active", joining_date: "2024-01-01" })).body.data;
  emp2 = (await post(hr, base, { first_name: "Asha", status: "active", joining_date: "2024-01-01" })).body.data;
  candidate = (await post(hr, base, { first_name: "Neel" })).body.data;
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

const url = (path = "") => `/api/companies/${A.id}/assets${path}`;

test("giving a laptop records the item and the hand-over together", async () => {
  const res = await post(hr, url(), {
    type: "laptop",
    brand: "Dell",
    model: "Latitude 5440",
    serial_number: "DL-778812",
    employee_id: emp.id,
    assigned_on: "2026-10-01",
    handover_notes: "With charger and bag",
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  laptop = res.body.data;
  assert.equal(laptop.asset_tag, "LAP-0001");
  assert.equal(laptop.status, "assigned");
  assert.equal(laptop.assigned_to_name, "Rohan Mehta");
});

test("an employee must be picked, and must be current", async () => {
  const none = await post(hr, url(), { type: "phone", assigned_on: "2026-10-01" });
  assert.equal(none.status, 422);
  assert.ok(none.body.error.details.fields.employee_id);
  const cand = await post(hr, url(), { type: "phone", employee_id: candidate.id, assigned_on: "2026-10-01" });
  assert.equal(cand.status, 400);
  const otherCo = (await post(admin, `/api/companies/${B.id}/employees`, { first_name: "X", status: "active", joining_date: "2024-01-01" })).body.data;
  const cross = await post(hr, url(), { type: "phone", employee_id: otherCo.id, assigned_on: "2026-10-01" });
  assert.equal(cross.status, 400);
});

test("phone IMEI is normalised and validated; UAE SIM numbers accepted", async () => {
  const bad = await post(hr, url(), { type: "phone", imei: "12345", employee_id: emp.id, assigned_on: "2026-10-01" });
  assert.equal(bad.status, 422);
  const res = await post(hr, url(), {
    type: "phone",
    brand: "Samsung",
    model: "Galaxy A15",
    imei: "35 209900 176148 1",
    sim_number: "+971 50 123 4567",
    employee_id: emp.id,
    assigned_on: "2026-10-01",
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  phone = res.body.data;
  assert.equal(phone.imei, "352099001761481");
  assert.equal(phone.sim_number, "+971501234567");
});

test("the same item can't be given to two people at once", async () => {
  const res = await post(hr, url(), { type: "phone", imei: "352099001761481", employee_id: emp2.id, assigned_on: "2026-10-02" });
  assert.equal(res.status, 409);
  assert.match(res.body.error.message, /Rohan Mehta/);
});

test("database guarantees only one open hand-over per item", async () => {
  await assert.rejects(
    pool.query("INSERT INTO asset_assignments (company_id, asset_id, employee_id, assigned_on, condition_out) VALUES (?, ?, ?, '2026-10-03', 'good')", [A.id, laptop.id, emp2.id]),
    /Duplicate entry/
  );
});

test("search finds items by IMEI and by holder", async () => {
  assert.equal((await hr.agent.get(url("?q=1761481"))).body.meta.total, 1);
  assert.equal((await hr.agent.get(url("?q=rohan"))).body.meta.total, 2);
  assert.equal((await hr.agent.get(url("?type=laptop"))).body.meta.total, 1);
});

test("employee view and profile count what they hold", async () => {
  const res = await hr.agent.get(`/api/companies/${A.id}/employees/${emp.id}/assets`);
  assert.equal(res.body.data.current.length, 2);
  const profile = await hr.agent.get(`/api/companies/${A.id}/employees/${emp.id}`);
  assert.equal(profile.body.data.asset_count, 2);
});

test("taking back rejects a date before hand-over, then records condition", async () => {
  const early = await post(hr, url(`/${laptop.id}/return`), { returned_on: "2026-09-01", condition: "good" });
  assert.equal(early.status, 400);
  const res = await post(hr, url(`/${laptop.id}/return`), { returned_on: "2026-10-15", condition: "damaged", notes: "Cracked hinge" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.status, "returned");
  assert.equal(res.body.data.assigned_to_name, null);

  const list = await hr.agent.get(url("?status=returned"));
  assert.equal(list.body.data[0].last_holder_name, "Rohan Mehta");
});

test("giving the same laptop (same serial) to someone else reuses its record", async () => {
  const res = await post(hr, url(), { type: "laptop", serial_number: "DL-778812", employee_id: emp2.id, assigned_on: "2026-10-20" });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.id, laptop.id);
  assert.equal(res.body.data.asset_tag, "LAP-0001");
  assert.equal(res.body.data.brand, "Dell");

  const detail = await hr.agent.get(url(`/${laptop.id}`));
  assert.deepEqual(
    detail.body.data.history.map((h) => h.full_name),
    ["Asha", "Rohan Mehta"]
  );
});

test("one-click given back (no details) and undo", async () => {
  const res = await post(hr, url(`/${laptop.id}/return`), {});
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.status, "returned");

  const undo = await post(hr, url(`/${laptop.id}/undo-return`));
  assert.equal(undo.status, 200, JSON.stringify(undo.body));
  assert.equal(undo.body.data.status, "assigned");
  assert.equal(undo.body.data.assigned_to_name, "Asha");

  const twice = await post(hr, url(`/${laptop.id}/undo-return`));
  assert.equal(twice.status, 409);
});

test("an item that never came back can be marked lost", async () => {
  const res = await post(hr, url(`/${phone.id}/return`), { returned_on: "2026-10-21", condition: "fair", outcome: "lost" });
  assert.equal(res.body.data.status, "lost");
  const again = await post(hr, url(`/${phone.id}/assign`), { employee_id: emp2.id, assigned_on: "2026-10-22" });
  assert.equal(again.status, 200);
});

test("summary counts per type", async () => {
  const res = await hr.agent.get(url("/summary"));
  assert.equal(res.body.data.laptop.assigned, 1);
  assert.equal(res.body.data.phone.assigned, 1);
});

test("editing keeps the tag unless a new one is given", async () => {
  const res = await patch(hr, url(`/${phone.id}`), { model: "Galaxy A16", asset_tag: "" });
  assert.equal(res.body.data.model, "Galaxy A16");
  assert.equal(res.body.data.asset_tag, "PHN-0002");
});

test("HR cannot see another company's assets", async () => {
  await hr.agent.get(`/api/companies/${B.id}/assets`).expect(403);
});

test("hand-overs and returns are audit-logged", async () => {
  const [rows] = await pool.query("SELECT action FROM audit_logs WHERE entity_type = 'asset'");
  const actions = new Set(rows.map((r) => r.action));
  for (const a of ["create", "assign", "return", "lost", "update", "undo_return"]) assert.ok(actions.has(a), `missing ${a}`);
});
