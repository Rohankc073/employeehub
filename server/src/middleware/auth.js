const { pool } = require("../db/pool");
const { unauthorized, forbidden } = require("../lib/errors");

/**
 * Loads the signed-in user fresh from the database on every request, so a
 * disabled account, a role change, or a password change takes effect at once.
 */
async function loadUser(req, _res, next) {
  const userId = req.session?.userId;
  if (!userId) return next();

  const [rows] = await pool.query(
    "SELECT id, name, email, phone, role, status, password_changed_at FROM users WHERE id = ?",
    [userId]
  );
  const user = rows[0];
  const changedAt = user?.password_changed_at ? new Date(user.password_changed_at).getTime() : 0;

  if (!user || user.status !== "active" || changedAt > (req.session.authAt || 0)) {
    return req.session.destroy(() => next());
  }

  if (user.role === "hr") {
    const [companies] = await pool.query(
      `SELECT c.id FROM user_companies uc JOIN companies c ON c.id = uc.company_id
       WHERE uc.user_id = ? AND c.status = 'active'`,
      [user.id]
    );
    user.companyIds = companies.map((c) => c.id);
  }

  delete user.password_changed_at;
  req.user = user;
  next();
}

function requireAuth(req, _res, next) {
  if (!req.user) return next(unauthorized());
  next();
}

const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) return next(unauthorized());
  if (!roles.includes(req.user.role)) return next(forbidden());
  next();
};

/** True if the user may work inside this company. Super admins can access all. */
function canAccessCompany(user, companyId) {
  if (!user) return false;
  if (user.role === "super_admin") return true;
  return user.companyIds?.includes(Number(companyId)) ?? false;
}

/** Guards routes shaped like /companies/:companyId/... */
function requireCompanyAccess(param = "companyId") {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!canAccessCompany(req.user, req.params[param])) return next(forbidden("You don't have access to this company."));
    next();
  };
}

module.exports = { loadUser, requireAuth, requireRole, requireCompanyAccess, canAccessCompany };
