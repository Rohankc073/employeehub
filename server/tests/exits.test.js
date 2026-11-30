const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD } = require("./helpers");

let app, admin, hr, A, B, emp, stayer, candidate, laptop, exit;

const post = (s, url, body = {}) => s.agent.post(url).set("X-CSRF-Token", s.csrf).send(body);
const patch = (s, url, body) => s.agent.patch(url).set("X-CSRF-Token", s.csrf).send(body);
const del = (s, url) => s.agent.delete(url).set("X-CSRF-Token", s.csrf);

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
  stayer = (await post(hr, base, { first_name: "Asha", status: "active", joining_date: "2024-01-01" })).body.data;
  candidate = (await post(hr, base, { first_name: "Neel" })).body.data;
  laptop = (await post(hr, `/api/companies/${A.id}/assets`, { type: "laptop", brand: "Dell", model: "Latitude", serial_number: "S1", employee_id: emp.id, assigned_on: "2026-01-10" })).body.data;
  await post(hr, `/api/companies/${A.id}/assets`, { type: "sim", sim_number: "+971501112233", sim_provider: "du", employee_id: emp.id, assigned_on: "2026-01-10" });
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

const exitUrl = (employeeId) => `/api/companies/${A.id}/employees/${employeeId}/exit`;
const exits = (path = "") => `/api/companies/${A.id}/exits${path}`;

test("validates dates and who can exit", async () => {
  const backwards = await post(hr, exitUrl(emp.id), { exit_type: "resignation", notice_date: "2026-10-10", last_working_day: "2026-10-01" });
  assert.equal(backwards.status, 422);
  assert.ok(backwards.body.error.details.fields.last_working_day);

  const beforeJoin = await post(hr, exitUrl(emp.id), { exit_type: "resignation", notice_date: "2023-01-01", last_working_day: "2023-02-01" });
  assert.equal(beforeJoin.status, 400);

  const cand = await post(hr, exitUrl(candidate.id), { exit_type: "resignation", notice_date: "2026-10-01", last_working_day: "2026-10-31" });
  assert.equal(cand.status, 400);
});

test("starting an exit puts them on notice and builds the checklist with their assets", async () => {
  const res = await post(hr, exitUrl(emp.id), { exit_type: "resignation", notice_date: "2026-10-01", last_working_day: "2026-10-31", reason: "Moving back home" });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  exit = res.body.data;
  assert.equal(exit.status, "in_progress");
  const assetItems = exit.items.filter((i) => i.kind === "asset");
  assert.equal(assetItems.length, 2);
  assert.ok(assetItems.some((i) => i.title.includes("Dell Latitude")));
  assert.ok(assetItems.some((i) => i.title.includes("du SIM")));
  assert.deepEqual(
    exit.items.filter((i) => i.kind === "custom").map((i) => i.title),
    ["Work handed over", "Final settlement paid"]
  );
  assert.equal(exit.can_complete, false);

  const profile = await hr.agent.get(`/api/companies/${A.id}/employees/${emp.id}`);
  assert.equal(profile.body.data.status, "on_notice");
  assert.equal(profile.body.data.last_working_day, "2026-10-31");

  const again = await post(hr, exitUrl(emp.id), { exit_type: "resignation", notice_date: "2026-10-01", last_working_day: "2026-10-31" });
  assert.equal(again.status, 409);
});

test("ticking an asset line gives it back; unticking undoes it", async () => {
  const assetItem = exit.items.find((i) => i.kind === "asset");
  const on = await patch(hr, exits(`/${exit.id}/items/${assetItem.id}`), { is_done: true });
  assert.equal(on.status, 200, JSON.stringify(on.body));
  assert.equal(on.body.data.items.find((i) => i.id === assetItem.id).is_done, true);
  const asset = await hr.agent.get(`/api/companies/${A.id}/assets/${assetItem.asset_id}`);
  assert.equal(asset.body.data.status, "returned");

  const off = await patch(hr, exits(`/${exit.id}/items/${assetItem.id}`), { is_done: false });
  assert.equal(off.status, 200);
  assert.equal(off.body.data.items.find((i) => i.id === assetItem.id).is_done, false);
  const back = await hr.agent.get(`/api/companies/${A.id}/assets/${assetItem.asset_id}`);
  assert.equal(back.body.data.status, "assigned");
  assert.equal(back.body.data.assigned_employee_id, emp.id);

  const rm = await del(hr, exits(`/${exit.id}/items/${assetItem.id}`));
  assert.equal(rm.status, 400);
});

test("completing is refused while anything is open", async () => {
  const res = await post(hr, exits(`/${exit.id}/complete`));
  assert.equal(res.status, 409);
  assert.match(res.body.error.message, /still open/);
});

test("assets given during notice are added to the checklist", async () => {
  await post(hr, `/api/companies/${A.id}/assets`, { type: "id_card", id_card_number: "CARD-9", employee_id: emp.id, assigned_on: "2026-10-05" });
  const res = await hr.agent.get(exitUrl(emp.id));
  assert.equal(res.body.data.items.filter((i) => i.kind === "asset").length, 3);
});

test("custom lines: add, tick with remarks, delete", async () => {
  let res = await post(hr, exits(`/${exit.id}/items`), { title: "Return parking card" });
  assert.equal(res.status, 201);
  const custom = res.body.data.items.find((i) => i.title === "Return parking card");
  res = await del(hr, exits(`/${exit.id}/items/${custom.id}`));
  assert.ok(!res.body.data.items.some((i) => i.id === custom.id));

  for (const item of res.body.data.items.filter((i) => i.kind === "custom")) {
    const t = await patch(hr, exits(`/${exit.id}/items/${item.id}`), { is_done: true, remarks: "Done" });
    assert.equal(t.status, 200);
  }
});

test("taking back every asset unlocks completion", async () => {
  let res = await hr.agent.get(exitUrl(emp.id));
  for (const item of res.body.data.items.filter((i) => i.kind === "asset")) {
    // The SIM was never returned: recorded as lost, which still closes the line.
    const outcome = item.asset_type === "sim" ? "lost" : "returned";
    await post(hr, `/api/companies/${A.id}/assets/${item.asset_id}/return`, { returned_on: "2026-10-30", condition: "good", outcome }).expect(200);
  }
  res = await hr.agent.get(exitUrl(emp.id));
  assert.equal(res.body.data.can_complete, true);
  assert.equal(res.body.data.progress.done, res.body.data.progress.total);
});

test("completing marks the employee exited and they can't get new assets", async () => {
  const res = await post(hr, exits(`/${exit.id}/complete`));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.status, "completed");

  const profile = await hr.agent.get(`/api/companies/${A.id}/employees/${emp.id}`);
  assert.equal(profile.body.data.status, "exited");
  const former = await hr.agent.get(`/api/companies/${A.id}/employees?status=former`);
  assert.equal(former.body.meta.total, 1);

  const give = await post(hr, `/api/companies/${A.id}/assets/${laptop.id}/assign`, { employee_id: emp.id, assigned_on: "2026-11-01" });
  assert.equal(give.status, 400);

  const tick = await post(hr, exits(`/${exit.id}/items`), { title: "Late item" });
  assert.equal(tick.status, 409);
});

test("a completed exit can still be edited, then undone to make them active again", async () => {
  const edit = await patch(hr, exits(`/${exit.id}`), { last_working_day: "2026-11-02", reason: "Corrected date" });
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  assert.equal(edit.body.data.last_working_day, "2026-11-02");
  let profile = await hr.agent.get(`/api/companies/${A.id}/employees/${emp.id}`);
  assert.equal(profile.body.data.last_working_day, "2026-11-02");

  const undo = await post(hr, exits(`/${exit.id}/cancel`), { reason: "Rejoined" });
  assert.equal(undo.status, 200, JSON.stringify(undo.body));
  profile = await hr.agent.get(`/api/companies/${A.id}/employees/${emp.id}`);
  assert.equal(profile.body.data.status, "active");
  assert.equal(profile.body.data.employee_code, "ACME-0001");

  const editCancelled = await patch(hr, exits(`/${exit.id}`), { reason: "x" });
  assert.equal(editCancelled.status, 409);
});

test("cancelling an exit makes the employee active again", async () => {
  const started = await post(hr, exitUrl(stayer.id), { exit_type: "resignation", notice_date: "2026-10-01", last_working_day: "2026-11-30" });
  assert.equal(started.status, 201);
  const res = await post(hr, exits(`/${started.body.data.id}/cancel`), { reason: "Withdrew resignation" });
  assert.equal(res.body.data.status, "cancelled");
  const profile = await hr.agent.get(`/api/companies/${A.id}/employees/${stayer.id}`);
  assert.equal(profile.body.data.status, "active");
  assert.equal(profile.body.data.last_working_day, null);
  // A new exit can be started later.
  await post(hr, exitUrl(stayer.id), { exit_type: "end_of_contract", notice_date: "2026-12-01", last_working_day: "2026-12-31" }).expect(201);
});

test("exit list shows progress and filters by status", async () => {
  const open = await hr.agent.get(exits("?status=in_progress"));
  assert.equal(open.body.meta.total, 1);
  assert.equal(open.body.data[0].full_name, "Asha");
  assert.ok(Number(open.body.data[0].items_total) > 0);
  const undone = await hr.agent.get(exits("?status=cancelled"));
  assert.ok(undone.body.data.some((x) => x.full_name === "Rohan Mehta"));
});

test("stats list who is leaving", async () => {
  const res = await hr.agent.get(`/api/companies/${A.id}/stats`);
  assert.equal(res.body.data.leaving.length, 1);
});

test("HR cannot touch another company's exits", async () => {
  await hr.agent.get(`/api/companies/${B.id}/exits`).expect(403);
  await hr.agent.get(exits("/999999")).expect(404);
});

test("exit steps are audit-logged", async () => {
  const [rows] = await pool.query("SELECT action FROM audit_logs WHERE entity_type = 'exit'");
  const actions = new Set(rows.map((r) => r.action));
  for (const a of ["start", "tick", "complete", "cancel", "reactivate"]) assert.ok(actions.has(a), `missing ${a}`);
});
