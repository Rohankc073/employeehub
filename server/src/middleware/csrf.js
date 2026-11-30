const crypto = require("crypto");
const { AppError } = require("../lib/errors");

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function issueCsrfToken(session) {
  session.csrfToken = crypto.randomBytes(32).toString("hex");
  return session.csrfToken;
}

function tokensMatch(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/**
 * Synchroniser-token CSRF protection for every state-changing request made with a
 * session. Requests without a session (e.g. login) must be JSON, which browsers
 * cannot send cross-site without a CORS preflight that our allowlist rejects.
 */
function csrfProtection(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  if (!req.session?.userId) {
    if (!req.is("application/json")) return next(new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Requests must be sent as JSON."));
    return next();
  }

  if (!tokensMatch(req.get("x-csrf-token"), req.session.csrfToken)) {
    return next(new AppError(403, "CSRF_FAILED", "Your session expired. Refresh the page and try again."));
  }
  next();
}

module.exports = { csrfProtection, issueCsrfToken };
