const { pool } = require("../../db/pool");
const { hashPassword, verifyPassword } = require("../../lib/password");
const { AppError, badRequest } = require("../../lib/errors");

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

const invalidCredentials = () => new AppError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");

async function authenticate(email, password) {
  const [rows] = await pool.query(
    "SELECT id, password_hash, status, failed_login_count, locked_until FROM users WHERE email = ?",
    [email]
  );
  const user = rows[0];

  // Always run bcrypt so response time doesn't reveal whether the email exists.
  const ok = await verifyPassword(password, user?.password_hash);

  if (!user) throw invalidCredentials();

  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    const mins = Math.ceil((new Date(user.locked_until) - Date.now()) / 60000);
    throw new AppError(423, "ACCOUNT_LOCKED", `Too many failed attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`);
  }

  if (!ok) {
    const attempts = user.failed_login_count + 1;
    const lock = attempts >= MAX_FAILED_ATTEMPTS;
    await pool.query(
      `UPDATE users SET failed_login_count = ?, locked_until = ${lock ? "DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? MINUTE)" : "NULL"} WHERE id = ?`,
      lock ? [0, LOCK_MINUTES, user.id] : [attempts, user.id]
    );
    throw invalidCredentials();
  }

  if (user.status !== "active") {
    throw new AppError(403, "ACCOUNT_DISABLED", "This account has been turned off. Contact your administrator.");
  }

  await pool.query(
    "UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = UTC_TIMESTAMP() WHERE id = ?",
    [user.id]
  );
  return user.id;
}

/** Companies shown in the company switcher. */
async function companiesFor(user) {
  if (user.role === "super_admin") {
    const [rows] = await pool.query(
      "SELECT id, name, code, color FROM companies WHERE status = 'active' ORDER BY name LIMIT 500"
    );
    return rows;
  }
  if (!user.companyIds?.length) return [];
  const [rows] = await pool.query(
    "SELECT id, name, code, color FROM companies WHERE id IN (?) AND status = 'active' ORDER BY name",
    [user.companyIds]
  );
  return rows;
}

async function changePassword(userId, currentPassword, newPassword) {
  const [rows] = await pool.query("SELECT password_hash FROM users WHERE id = ?", [userId]);
  if (!(await verifyPassword(currentPassword, rows[0]?.password_hash))) {
    throw badRequest("Current password is incorrect.", { fields: { currentPassword: "Current password is incorrect." } });
  }
  if (currentPassword === newPassword) {
    throw badRequest("Choose a password you haven't used here.", { fields: { newPassword: "Must differ from the current password." } });
  }
  const hash = await hashPassword(newPassword);
  await pool.query("UPDATE users SET password_hash = ?, password_changed_at = UTC_TIMESTAMP() WHERE id = ?", [hash, userId]);
}

module.exports = { authenticate, companiesFor, changePassword };
