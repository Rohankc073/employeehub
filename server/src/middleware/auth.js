const { pool } = require("../db/pool");
const { unauthorized, forbidden } = require("../lib/errors");

/**
 * Loads the signed-in user fresh from the database on every request, so a
 * disabled account, a role change, or a password change takes effect at once.
 */
async function loadUser(req, _res, next) {
  const userId = req.session?.userId;
  if (!userId) return next();

  // One query: the account plus the active companies it's linked to.
  const [rows] = await pool.query(
    `SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.password_changed_at,
            (SELECT JSON_ARRAYAGG(c.id) FROM user_companies uc JOIN companies c ON c.id = uc.company_id
              WHERE uc.user_id = u.id AND c.status = 'active') AS company_ids
       FROM users u WHERE u.id = ?`,
    [userId]
  );
  const user = rows[0];
  const changedAt = user?.password_changed_at ? new Date(user.password_changed_at).getTime() : 0;

  if (!user || user.status !== "active" || changedAt > (req.session.authAt || 0)) {
    return req.session.destroy(() => next());
  }

  // JSON_ARRAYAGG, not GROUP_CONCAT: GROUP_CONCAT silently cuts long lists, which could turn an id into a different one.
  if (user.role === "hr") user.companyIds = (typeof user.company_ids === "string" ? JSON.parse(user.company_ids) : user.company_ids ?? []).map(Number);
  delete user.company_ids;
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
