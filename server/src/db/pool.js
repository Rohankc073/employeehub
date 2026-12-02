const mysql = require("mysql2/promise");
const env = require("../config/env");

const pool = mysql.createPool({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  connectionLimit: env.DB_POOL_SIZE,
  waitForConnections: true,
  queueLimit: 0,
  enableKeepAlive: true,
  timezone: "Z",
  dateStrings: ["DATE"],
  charset: "utf8mb4",
});

// MySQL picks one side of a deadlock (or a too-long lock wait) and rolls it back. The
// documented remedy is to run that transaction again, so busy moments with many HRs
// saving at once don't show anyone an error.
const RETRYABLE = new Set(["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"]);
const ATTEMPTS = 3;

/**
 * Run fn inside a transaction; commits on success, rolls back on any error.
 * fn may run more than once (after a deadlock), so it should only change the database.
 */
async function withTransaction(fn) {
  for (let attempt = 1; ; attempt++) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback().catch(() => {});
      if (!RETRYABLE.has(err.code) || attempt >= ATTEMPTS) throw err;
    } finally {
      conn.release();
    }
    await new Promise((r) => setTimeout(r, 20 * attempt + Math.random() * 50));
  }
}

/**
 * Take the company's row lock for the rest of the transaction. Attendance saves, payroll
 * lines and finalise/reopen all take it first, so for one company they happen one after
 * another (each takes milliseconds) and a save can never slip past a payroll being finalised.
 */
async function lockCompany(conn, companyId) {
  await conn.query("SELECT id FROM companies WHERE id = ? FOR UPDATE", [companyId]);
}

module.exports = { pool, withTransaction, lockCompany };
