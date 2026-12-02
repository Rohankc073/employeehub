// Company isolation for the routes added after isolation.test.js: candidate delete, leave,
// auto-fill, holiday ranges, uploads, asset assign/undo, exit checklist items, notifications,
// the "My account" profile and the admin-only screens. Hema is HR for Acme only; nothing she
// sends may read or change Bolt's data, and nothing she can see may mention it.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD } = require("./helpers");

let app, admin, hr, A, B;
let bEmp, bCandidate, bHoliday, bAsset, bReturned, bExit, bHr, aEmp;
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const LEAK = /Zara|Boltwood|Yusuf|Boltcand|BOLT-|Bolt break|Bolt HR/;

const send = (s, method, url, body) => s.agent[method](url).set("X-CSRF-Token", s.csrf).send(body);
const post = (s, url, body = {}) => send(s, "post", url, body);
const ok = (res, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body.data;
};
const a = (path = "") => `/api/companies/${A.id}${path}`;
const b = (path = "") => `/api/companies/${B.id}${path}`;

async function snapshot() {
  const one = async (sql, args) => (await pool.query(sql, args))[0];
  return JSON.stringify({
    emp: await one("SELECT id, first_name, status FROM employees WHERE company_id = ? ORDER BY id", [B.id]),
    att: await one("SELECT employee_id, date, status, company_id FROM attendance WHERE employee_id IN (?, ?) ORDER BY id", [bEmp.id, bCandidate.id]),
    hol: await one("SELECT id, date, name FROM company_holidays WHERE company_id = ? ORDER BY id", [B.id]),
    docs: await one("SELECT id, company_id, deleted_at FROM employee_documents WHERE employee_id IN (?, ?) ORDER BY id", [bEmp.id, bCandidate.id]),
    asg: await one("SELECT asset_id, employee_id, returned_on FROM asset_assignments WHERE company_id = ? ORDER BY id", [B.id]),
    items: await one("SELECT id, exit_id FROM exit_checklist_items WHERE exit_id = ? ORDER BY id", [bExit.id]).catch(() => []),
    hrs: await one("SELECT id, status, password_hash FROM users WHERE id = ?", [bHr.id]),
  });
}

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local" });
  admin = await signIn(app, "owner@test.local");
  A = ok(await post(admin, "/api/companies", { name: "Acme", code: "ACME" }), 201);
  B = ok(await post(admin, "/api/companies", { name: "Bolt", code: "BOLT" }), 201);
  await post(admin, "/api/hr-accounts", { name: "Hema", email: "hema@test.local", password: PASSWORD, companyIds: [A.id] });
  bHr = ok(await post(admin, "/api/hr-accounts", { name: "Bolt HR", email: "bolthr@test.local", password: PASSWORD, companyIds: [B.id] }), 201);
  hr = await signIn(app, "hema@test.local");

  aEmp = ok(await post(hr, a("/employees"), { first_name: "Amir", status: "active", joining_date: "2024-01-01", monthly_salary: 3000 }), 201);
  bEmp = ok(await post(admin, b("/employees"), { first_name: "Zara", last_name: "Boltwood", status: "active", joining_date: "2024-01-01", monthly_salary: 9000 }), 201);
  bCandidate = ok(await post(admin, b("/employees"), { first_name: "Yusuf", last_name: "Boltcand" }), 201);
  ok(await admin.agent.post(b(`/employees/${bCandidate.id}/documents`)).set("X-CSRF-Token", admin.csrf).field("category", "passport").attach("file", PDF, "p.pdf"), 201);
  ok(await post(admin, b("/attendance/leave"), { employee_id: bEmp.id, from: "2026-12-14", to: "2026-12-16", status: "paid_leave" }));
  bHoliday = ok(await post(admin, b("/holidays"), { date: "2026-12-24", end_date: "2026-12-26", name: "Bolt break" }), 201);
  bAsset = ok(await post(admin, b("/assets"), { type: "laptop", brand: "Dell", model: "XPS", serial_number: "BOLT-9", employee_id: bEmp.id, assigned_on: "2026-01-10" }), 201);
  bReturned = ok(await post(admin, b("/assets"), { type: "phone", brand: "Apple", model: "11", imei: "350000000000001", employee_id: bEmp.id, assigned_on: "2026-01-10" }), 201);
  ok(await post(admin, b(`/assets/${bReturned.id}/return`), { returned_on: "2026-02-01", condition: "good" }));
  bExit = ok(await post(admin, b(`/employees/${bEmp.id}/exit`), { exit_type: "resignation", notice_date: "2026-11-01", last_working_day: "2026-12-31" }), 201);
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

test("Bolt's URLs refuse Acme's HR on the newer routes", async () => {
  const before = await snapshot();
  const calls = [
    ["delete", b(`/employees/${bCandidate.id}`)],
    ["get", b("/attendance/leave/periods")],
    ["get", b(`/attendance/leave?employee_id=${bEmp.id}&from=2026-12-14&to=2026-12-16`)],
    ["post", b("/attendance/leave"), { employee_id: bEmp.id, from: "2026-12-17", to: "2026-12-18", status: "sick_leave" }],
    ["post", b("/attendance/leave/cancel"), { employee_id: bEmp.id, from: "2026-12-14", to: "2026-12-16" }],
    ["get", b("/attendance/fill?from=2026-12-01&to=2026-12-05")],
    ["post", b("/attendance/fill"), { from: "2026-12-01", to: "2026-12-05" }],
    ["delete", b(`/holidays/${bHoliday.id}`)],
    ["post", b(`/assets/${bReturned.id}/assign`), { employee_id: bEmp.id, assigned_on: "2026-03-01" }],
    ["post", b(`/assets/${bReturned.id}/undo-return`), {}],
    ["post", b(`/employees/${bEmp.id}/documents`)],
    ["post", b(`/exits/${bExit.id}/items`), { label: "Hack" }],
    ["post", b(`/exits/${bExit.id}/complete`), {}],
    ["get", b(`/employees/${bEmp.id}/assets`)],
    ["get", b("/stats")],
  ];
  for (const [method, url, body] of calls) {
    const res = method === "get" ? await hr.agent.get(url) : await send(hr, method, url, body);
    assert.equal(res.status, 403, `${method.toUpperCase()} ${url} gave ${res.status}`);
    assert.doesNotMatch(JSON.stringify(res.body ?? ""), LEAK, `${url} leaked data`);
  }
  assert.equal(await snapshot(), before, "Bolt's data changed");
});

test("Bolt's ids under Acme's URLs are not found and change nothing", async () => {
  const before = await snapshot();
  const calls = [
    ["delete", a(`/employees/${bCandidate.id}`)],
    ["get", a(`/attendance/leave?employee_id=${bEmp.id}&from=2026-12-14&to=2026-12-16`)],
    ["post", a("/attendance/leave"), { employee_id: bEmp.id, from: "2026-12-17", to: "2026-12-18", status: "sick_leave" }],
    ["post", a("/attendance/leave/cancel"), { employee_id: bEmp.id, from: "2026-12-14", to: "2026-12-16" }],
    ["delete", a(`/holidays/${bHoliday.id}`)],
    ["post", a(`/assets/${bReturned.id}/assign`), { employee_id: aEmp.id, assigned_on: "2026-03-01" }],
    ["post", a(`/assets/${bReturned.id}/undo-return`), {}],
    ["post", a(`/exits/${bExit.id}/items`), { label: "Hack" }],
    ["post", a(`/exits/${bExit.id}/complete`), {}],
    ["get", a(`/employees/${bEmp.id}/assets`)],
  ];
  for (const [method, url, body] of calls) {
    const res = method === "get" ? await hr.agent.get(url) : await send(hr, method, url, body);
    assert.ok(res.status >= 400 && res.status < 500, `${method.toUpperCase()} ${url} gave ${res.status}`);
    assert.doesNotMatch(JSON.stringify(res.body ?? ""), LEAK, `${url} leaked data`);
  }
  // Leave periods for a Bolt person through Acme come back empty, not Bolt's leave.
  const periods = ok(await hr.agent.get(a(`/attendance/leave/periods?employee_id=${bEmp.id}`)));
  assert.deepEqual(periods.periods, []);

  // Uploading to a Bolt person through Acme's URL.
  const up = await hr.agent.post(a(`/employees/${bEmp.id}/documents`)).set("X-CSRF-Token", hr.csrf).field("category", "other").attach("file", PDF, "x.pdf");
  assert.equal(up.status, 404, JSON.stringify(up.body));

  // Giving one of Acme's assets to a Bolt person.
  const mine = ok(await post(hr, a("/assets"), { type: "laptop", brand: "HP", model: "X", serial_number: "ACME-1", employee_id: aEmp.id, assigned_on: "2026-01-10" }), 201);
  ok(await post(hr, a(`/assets/${mine.id}/return`), { returned_on: "2026-02-01", condition: "good" }));
  const give = await post(hr, a(`/assets/${mine.id}/assign`), { employee_id: bEmp.id, assigned_on: "2026-03-01" });
  assert.ok(give.status >= 400 && give.status < 500, `assign to a Bolt person gave ${give.status}`);

  assert.equal(await snapshot(), before, "Bolt's data changed");
});

test("HR can't use the admin screens, and their own panel shows only Acme", async () => {
  const before = await snapshot();
  const calls = [
    ["get", "/api/hr-accounts"],
    ["get", `/api/hr-accounts/${bHr.id}`],
    ["patch", `/api/hr-accounts/${bHr.id}`, { name: "X" }],
    ["post", `/api/hr-accounts/${bHr.id}/reset-password`, { password: "Changed12345" }],
    ["post", `/api/hr-accounts/${bHr.id}/status`, { status: "disabled" }],
    ["post", "/api/hr-accounts", { name: "Sneaky", email: "sneaky@test.local", password: PASSWORD, companyIds: [B.id] }],
    ["get", "/api/companies"],
    ["post", "/api/companies", { name: "Mine", code: "MINE" }],
    ["patch", a(), { name: "Renamed" }],
    ["get", a("/hr-accounts")],
  ];
  for (const [method, url, body] of calls) {
    const res = method === "get" ? await hr.agent.get(url) : await send(hr, method, url, body);
    assert.equal(res.status, 403, `${method.toUpperCase()} ${url} gave ${res.status}`);
  }
  const [[sneaky]] = await pool.query("SELECT COUNT(*) AS n FROM users WHERE email = 'sneaky@test.local'");
  assert.equal(sneaky.n, 0);
  assert.equal(await snapshot(), before);

  const profile = ok(await hr.agent.get("/api/auth/profile"));
  assert.deepEqual(profile.companies.map((c) => c.code), ["ACME"]);
  assert.doesNotMatch(JSON.stringify(profile), /Bolt|password_hash/);

  const notes = ok(await hr.agent.get("/api/notifications"));
  assert.doesNotMatch(JSON.stringify(notes), LEAK);
  assert.ok(notes.items.every((n) => n.company_id === A.id), "a reminder from another company");
});
