const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const env = require("../config/env");

// In-memory counters work for a single server process. When running several
// instances behind a load balancer, plug a shared store (e.g. rate-limit-redis)
// into the `store` option of each limiter below.

const handler = (_req, res, _next, options) =>
  res.status(options.statusCode).json({
    error: { code: "RATE_LIMITED", message: "Too many requests. Wait a moment and try again." },
  });

const common = { standardHeaders: "draft-8", legacyHeaders: false, handler, skip: () => env.isTest };

/** General API ceiling per signed-in user (or IP when signed out). */
const apiLimiter = rateLimit({
  ...common,
  windowMs: 60 * 1000,
  limit: 300,
  keyGenerator: (req) => (req.session?.userId ? `u:${req.session.userId}` : ipKeyGenerator(req.ip)),
});

/** Login attempts per IP. Account lockout in the auth service covers per-account guessing. */
const loginLimiter = rateLimit({
  ...common,
  windowMs: 15 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => ipKeyGenerator(req.ip),
});

/** AI endpoints are expensive and the free Gemini tier is capped. */
const aiLimiter = rateLimit({
  ...common,
  windowMs: 60 * 1000,
  limit: 10,
  keyGenerator: (req) => `ai:${req.session?.userId ?? ipKeyGenerator(req.ip)}`,
});

module.exports = { apiLimiter, loginLimiter, aiLimiter };
