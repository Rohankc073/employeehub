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

/** Download an Excel file with a signed-in agent: the response plus the opened workbook. */
async function getWorkbook(agent, url) {
  const ExcelJS = require("exceljs");
  const res = await agent
    .get(url)
    .buffer(true)
    .parse((r, cb) => {
      const chunks = [];
      r.on("data", (c) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
  const wb = new ExcelJS.Workbook();
  if (res.status === 200) await wb.xlsx.load(res.body);
  return { res, wb };
}

/** Download a PDF with a signed-in agent: the response, its bytes and its text (one line per row). */
async function getPdf(agent, url) {
  const res = await agent
    .get(url)
    .buffer(true)
    .parse((r, cb) => {
      const chunks = [];
      r.on("data", (c) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
  let text = "";
  let pages = 0;
  if (res.status === 200) {
    const { PDFParse } = require("pdf-parse");
    const parser = new PDFParse({ data: res.body });
    try {
      const out = await parser.getText();
      text = out.text;
      pages = out.total ?? out.pages?.length ?? 0;
    } finally {
      await parser.destroy?.();
    }
  }
  return { res, text, pages };
}

/** A sheet's rows as plain arrays of cell values (formulas give their worked-out result). */
function sheetRows(ws) {
  const rows = [];
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    rows[n] = row.values.slice(1).map((v) => (v && typeof v === "object" && "result" in v ? v.result : v && v.richText ? v.richText.map((t) => t.text).join("") : v));
  });
  return rows;
}

module.exports = { resetDb, createUser, signIn, createApp, pool, PASSWORD, request, getWorkbook, getPdf, sheetRows };
