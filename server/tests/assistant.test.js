const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const env = require("../src/config/env");
const { resetDb, createUser, signIn, createApp, pool, PASSWORD } = require("./helpers");

let app, admin, hr, A, B, rohanA, rohanB;

const post = (s, url, body = {}) => s.agent.post(url).set("X-CSRF-Token", s.csrf).send(body);
const ask = (s, text, history = []) => post(s, "/api/assistant", { messages: [...history, { role: "user", text }] });

before(async () => {
  await resetDb();
  app = createApp();
  await createUser({ email: "owner@test.local", name: "Owner" });
  admin = await signIn(app, "owner@test.local");
  A = (await post(admin, "/api/companies", { name: "Acme Trading", code: "ACME" })).body.data;
  B = (await post(admin, "/api/companies", { name: "Bolt Logistics", code: "BOLT" })).body.data;
  await post(admin, "/api/hr-accounts", { name: "Hema", email: "hema@test.local", password: PASSWORD, companyIds: [A.id] });
  hr = await signIn(app, "hema@test.local");
  rohanA = (await post(admin, `/api/companies/${A.id}/employees`, { first_name: "Rohan", last_name: "Mehta", status: "active", joining_date: "2024-01-01", monthly_salary: 5500, nationality: "IN" })).body.data;
  rohanB = (await post(admin, `/api/companies/${B.id}/employees`, { first_name: "Rohan", last_name: "Verma", status: "active", joining_date: "2025-03-01", monthly_salary: 7000 })).body.data;
  await post(admin, `/api/companies/${A.id}/employees`, { first_name: "Asha", status: "active", joining_date: "2024-01-01", monthly_salary: 4000 });
  await post(admin, `/api/companies/${A.id}/assets`, { type: "laptop", brand: "Dell", model: "Latitude", serial_number: "DL-1", employee_id: rohanA.id, assigned_on: "2026-01-01" });
});

after(async () => {
  await app.locals.sessionStore.close();
  await pool.end();
});

test("without AI: a question becomes a name search across the user's companies", async () => {
  const res = await ask(admin, "What is the salary of Rohan?");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.mode, "search");
  assert.deepEqual(res.body.data.cards.people.map((p) => p.full_name).sort(), ["Rohan Mehta", "Rohan Verma"]);
  const mehta = res.body.data.cards.people.find((p) => p.full_name === "Rohan Mehta");
  assert.equal(Number(mehta.monthly_salary), 5500);
  assert.equal(mehta.company_code, "ACME");
  assert.equal(Number(mehta.assets_held), 1);
  assert.match(res.body.data.answer, /2 people/);
});

test("HR only finds people in their own companies", async () => {
  const res = await ask(hr, "rohan");
  assert.deepEqual(res.body.data.cards.people.map((p) => p.full_name), ["Rohan Mehta"]);
});

test("asset questions search assets and show who has them", async () => {
  const res = await ask(hr, "who has the dell laptop");
  assert.equal(res.body.data.cards.assets.length, 1);
  assert.equal(res.body.data.cards.assets[0].holder_name, "Rohan Mehta");
});

test("validation: the last message must be a question; long input refused", async () => {
  await post(hr, "/api/assistant", { messages: [{ role: "assistant", text: "hi" }] }).expect(422);
  await post(hr, "/api/assistant", { messages: [{ role: "user", text: "x".repeat(1001) }] }).expect(422);
});

function mockGemini(turns, seen = []) {
  let i = 0;
  return async (url, opts) => {
    assert.match(String(url), /generativelanguage/);
    seen.push(JSON.parse(opts.body));
    const parts = turns[Math.min(i++, turns.length - 1)];
    return { ok: true, json: async () => ({ candidates: [{ content: { role: "model", parts } }] }) };
  };
}

async function withAi(fetchImpl, fn) {
  const real = global.fetch;
  env.GEMINI_API_KEY = "test-key";
  global.fetch = fetchImpl;
  try {
    await fn();
  } finally {
    global.fetch = real;
    env.GEMINI_API_KEY = "";
  }
}

test("with AI: the model calls a tool, we run it, and its answer comes back with cards", async () => {
  const seen = [];
  await withAi(
    mockGemini(
      [
        [{ functionCall: { name: "find_people", args: { name: "rohan" } } }],
        [{ text: "There are 2 people called Rohan: Rohan Mehta (Acme, AED 5,500) and Rohan Verma (Bolt, AED 7,000)." }],
      ],
      seen
    ),
    async () => {
      const res = await ask(admin, "what is the salary of rohan");
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.data.mode, "ai");
      assert.match(res.body.data.answer, /2 people called Rohan/);
      assert.equal(res.body.data.cards.people.length, 2);
    }
  );
  // The tool result went back to the model, and the system prompt names the user's companies.
  const second = seen[1];
  const fr = second.contents.at(-1).parts[0].functionResponse;
  assert.equal(fr.name, "find_people");
  assert.equal(fr.response.result.total, 2);
  assert.match(second.systemInstruction.parts[0].text, /Acme Trading \(ACME\)/);
});

test("with AI: tools stay inside the user's companies even if the model asks for another", async () => {
  await withAi(
    mockGemini([
      [
        { functionCall: { name: "find_people", args: { name: "rohan", company: "BOLT" } } },
        { functionCall: { name: "person_details", args: { employee_id: rohanB.id } } },
      ],
      [{ text: "No matches." }],
    ]),
    async () => {
      const res = await ask(hr, "rohan at bolt");
      assert.equal(res.body.data.cards.people.length, 0);
    }
  );
});

test("with AI: bad tool arguments don't crash the request", async () => {
  await withAi(
    mockGemini([[{ functionCall: { name: "find_people", args: { limit: 9999 } } }], [{ text: "Sorry." }]]),
    async () => {
      const res = await ask(hr, "everyone");
      assert.equal(res.status, 200);
    }
  );
});

test("with AI: quota errors fall back to plain search with a notice", async () => {
  await withAi(
    async () => ({ ok: false, status: 429, text: async () => "quota" }),
    async () => {
      const res = await ask(hr, "rohan");
      assert.equal(res.body.data.mode, "search");
      assert.match(res.body.data.notice, /limit/);
      assert.equal(res.body.data.cards.people.length, 1);
    }
  );
});

test("questions are audit-logged", async () => {
  const [[{ n }]] = await pool.query("SELECT COUNT(*) AS n FROM audit_logs WHERE entity_type = 'assistant' AND action = 'ask'");
  assert.ok(n >= 5);
});
