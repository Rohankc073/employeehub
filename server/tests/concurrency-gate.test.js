// The upload gate: uploads are held in memory while they're checked, so only a few run at once
// and the rest wait their turn. Memory then stays bounded however many HRs upload together.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const request = require("supertest");
const { concurrencyGate } = require("../src/lib/concurrency");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function appWith(max, handler) {
  const app = express();
  app.post("/up", concurrencyGate(max), handler);
  return app;
}

test("no more than the limit run at once, and every request still finishes", async () => {
  let running = 0;
  let peak = 0;
  const app = appWith(2, async (_req, res) => {
    running++;
    peak = Math.max(peak, running);
    await sleep(60);
    running--;
    res.json({ ok: true });
  });
  const results = await Promise.all(Array.from({ length: 7 }, () => request(app).post("/up")));
  assert.deepEqual(results.map((r) => r.status), Array(7).fill(200));
  assert.equal(peak, 2);
});

test("a failed request frees its place for the next one", async () => {
  const app = appWith(1, (req, res) => {
    if (req.query.fail) return res.status(400).json({ error: "bad" });
    res.json({ ok: true });
  });
  app.use((err, _req, res, _next) => res.status(500).json({ error: err.message }));
  const statuses = [];
  for (let i = 0; i < 5; i++) statuses.push((await request(app).post(`/up?fail=${i % 2 ? "" : "1"}`)).status);
  assert.deepEqual(statuses, [400, 200, 400, 200, 400]);
  // And concurrent ones after errors still all get through.
  const after = await Promise.all(Array.from({ length: 4 }, () => request(app).post("/up")));
  assert.deepEqual(after.map((r) => r.status), [200, 200, 200, 200]);
});

test("someone who gives up while waiting doesn't hold a place", async () => {
  let started = 0;
  const app = appWith(1, async (_req, res) => {
    started++;
    await sleep(150);
    res.json({ ok: true });
  });
  const server = app.listen(0);
  const url = `http://127.0.0.1:${server.address().port}/up`;
  try {
    const first = fetch(url, { method: "POST" });
    await sleep(20);
    const quitter = new AbortController();
    const second = fetch(url, { method: "POST", signal: quitter.signal }).catch(() => "aborted");
    await sleep(20);
    quitter.abort();
    assert.equal(await second, "aborted");
    assert.equal((await first).status, 200);
    const third = await fetch(url, { method: "POST" });
    assert.equal(third.status, 200);
    assert.equal(started, 2, "the request that gave up should never have run");
  } finally {
    server.close();
  }
});
