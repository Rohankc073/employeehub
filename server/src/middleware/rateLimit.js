const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const env = require("../config/env");

// In-memory counters work for a single server process. When running several
// instances behind a load balancer, plug a shared store (e.g. rate-limit-redis)
// into the `store` option of each limiter below.

const handler = (_req, res, _next, options) =>
  res.status(options.statusCode).json({
    error: { code: "RATE_LIMITED", message: "Too many requests. Wait a moment and try again." },
  });

// Off in tests (they make hundreds of requests), except in the test that checks the limits.
const common = { standardHeaders: "draft-8", legacyHeaders: false, handler, skip: () => env.isTest && process.env.RATE_LIMITS !== "on" };

/**
 * General API ceiling per signed-in user, or per IP when signed out. Signed out, the only calls
 * are the session check each page load makes and sign-in itself (which has its own limit), but
 * a whole office can share one IP, so that allowance is large: 200+ people opening the app at
 * 9 am from behind one router must not be turned away.
 */
const apiLimiter = rateLimit({
  ...common,
  windowMs: 60 * 1000,
  limit: (req) => (req.session?.userId ? 300 : 3000),
  keyGenerator: (req) => (req.session?.userId ? `u:${req.session.userId}` : ipKeyGenerator(req.ip)),
});

/**
 * Failed sign-ins per IP: at most 50 in 15 minutes. A sign-in is only counted once it has
 * failed, so successful ones never use up the allowance, even when a whole office behind one
 * shared IP signs in at the same moment. The per-account lockout (5 wrong passwords) covers
 * guessing one account; this covers trying many accounts from one place.
 */
function failedSignInLimiter({ windowMs = 15 * 60 * 1000, limit = 50 } = {}) {
  const failures = new Map(); // ip -> { count, resetAt }
  setInterval(() => {
    const now = Date.now();
    for (const [ip, f] of failures) if (f.resetAt <= now) failures.delete(ip);
  }, windowMs).unref();

  return (req, res, next) => {
    if (common.skip()) return next();
    const ip = ipKeyGenerator(req.ip);
    const now = Date.now();
    const f = failures.get(ip);
    if (f && f.resetAt > now && f.count >= limit) {
      res.setHeader("Retry-After", String(Math.ceil((f.resetAt - now) / 1000)));
      return res.status(429).json({ error: { code: "RATE_LIMITED", message: "Too many failed sign-ins from this network. Wait a few minutes and try again." } });
    }
    res.on("finish", () => {
      if (res.statusCode < 400 || res.statusCode === 429) return;
      const cur = failures.get(ip);
      if (cur && cur.resetAt > Date.now()) cur.count++;
      else failures.set(ip, { count: 1, resetAt: Date.now() + windowMs });
    });
    next();
  };
}

const loginLimiter = failedSignInLimiter();

/** Offer-letter field detection can call Gemini, which is costly and capped on the free tier. */
const aiLimiter = rateLimit({
  ...common,
  windowMs: 60 * 1000,
  limit: 10,
  keyGenerator: (req) => `ai:${req.session?.userId ?? ipKeyGenerator(req.ip)}`,
});

module.exports = { apiLimiter, loginLimiter, aiLimiter, failedSignInLimiter };
