const request = require("supertest");
const { pool } = require("../src/db/pool");
const { migrate } = require("../src/db/migrate");
const { hashPassword } = require("../src/lib/password");
const { createApp } = require("../src/app");

const PASSWORD = "Test-Passw0rd";

async function resetDb() {
  if (!process.env.DB_NAME?.endsWith("_test")) throw new Error("Refusing to reset a non-test database");
  await migrate({ log: () => {} });
  await pool.query("SET FOREIGN_KEY_CHECKS = 0");
  const [tables] = await pool.query(
    "SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name <> 'schema_migrations'"
  );
  for (const { t } of tables) await pool.query(`TRUNCATE TABLE \`${t}\``);
  await pool.query("SET FOREIGN_KEY_CHECKS = 1");
}

async function createUser({ email, role = "super_admin", name = "Test User", status = "active" }) {
  const hash = await hashPassword(PASSWORD);
  const [r] = await pool.query("INSERT INTO users (name, email, password_hash, role, status) VALUES (?, ?, ?, ?, ?)", [
    name,
    email,
    hash,
    role,
    status,
  ]);
  return r.insertId;
}

/** Returns a supertest agent that is signed in, plus its CSRF token. */
async function signIn(app, email, password = PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ email, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, csrf: res.body.csrfToken, body: res.body };
}

module.exports = { resetDb, createUser, signIn, createApp, pool, PASSWORD, request };
