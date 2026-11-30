// Creates (or resets the password of) a Super Admin account.
//   npm run create-superadmin                      -> uses SEED_SUPERADMIN_* from .env
//   npm run create-superadmin -- --email a@b.com --name "Owner" --password "..."
const { pool } = require("../src/db/pool");
const { hashPassword, passwordSchema } = require("../src/lib/password");

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const name = arg("name") || process.env.SEED_SUPERADMIN_NAME || "Owner";
  const email = (arg("email") || process.env.SEED_SUPERADMIN_EMAIL || "").trim().toLowerCase();
  const password = arg("password") || process.env.SEED_SUPERADMIN_PASSWORD;

  if (!email || !password) throw new Error("Provide --email and --password, or set SEED_SUPERADMIN_EMAIL / SEED_SUPERADMIN_PASSWORD in .env");
  const check = passwordSchema.safeParse(password);
  if (!check.success) throw new Error(`Password too weak: ${check.error.issues[0].message}`);

  const hash = await hashPassword(password);
  const [existing] = await pool.query("SELECT id FROM users WHERE email = ?", [email]);
  if (existing.length) {
    await pool.query(
      "UPDATE users SET name = ?, password_hash = ?, role = 'super_admin', status = 'active', failed_login_count = 0, locked_until = NULL, password_changed_at = UTC_TIMESTAMP() WHERE id = ?",
      [name, hash, existing[0].id]
    );
    console.log(`Updated super admin ${email}`);
  } else {
    await pool.query("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'super_admin')", [name, email, hash]);
    console.log(`Created super admin ${email}`);
  }
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
