const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const express = require("express");
const session = require("express-session");
const MySQLStore = require("express-mysql-session")(session);
const helmet = require("helmet");
const cors = require("cors");
const compression = require("compression");
const pinoHttp = require("pino-http");

const env = require("./config/env");
const logger = require("./lib/logger");
const { pool } = require("./db/pool");
const { loadUser, requireAuth } = require("./middleware/auth");
const { csrfProtection } = require("./middleware/csrf");
const { apiLimiter } = require("./middleware/rateLimit");
const { notFoundHandler, errorHandler } = require("./middleware/errorHandler");

function createApp() {
  const app = express();

  // Behind one reverse proxy (nginx) in production, so req.ip is the client's. TRUST_PROXY=false when opened directly.
  app.set("trust proxy", env.trustProxy ? 1 : false);
  app.disable("x-powered-by");

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = req.headers["x-request-id"] || crypto.randomUUID();
        res.setHeader("x-request-id", id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url.startsWith("/api/health") },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info"),
      serializers: { req: (req) => ({ id: req.id, method: req.method, url: req.url }), res: (res) => ({ statusCode: res.statusCode }) },
    })
  );

  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: "same-site" },
    })
  );
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || env.clientOrigins.includes(origin)),
      credentials: true,
      allowedHeaders: ["Content-Type", "X-CSRF-Token", "X-Request-Id"],
      exposedHeaders: ["X-Request-Id", "RateLimit", "RateLimit-Policy"],
    })
  );
  app.use(compression());
  // Letters can carry embedded images, so offer-letter routes accept larger bodies.
  const smallJson = express.json({ limit: "1mb" });
  const largeJson = express.json({ limit: "6mb" });
  app.use((req, res, next) => (/\/offer-(templates|letters)\//.test(req.path) ? largeJson : smallJson)(req, res, next));

  app.use("/api/health", require("./modules/health/health.routes"));

  const store = new MySQLStore(
    {
      createDatabaseTable: true,
      clearExpired: true,
      checkExpirationInterval: 15 * 60 * 1000,
      expiration: env.SESSION_IDLE_MINUTES * 60 * 1000,
      schema: { tableName: "sessions" },
    },
    pool
  );

  // Pushing a session's expiry forward is a database write (flushed to disk). express-session
  // asks for it on every request; once a minute per session is plenty against an idle
  // timeout measured in hours, and saves one disk write per click.
  const TOUCH_EVERY_MS = 60 * 1000;
  const lastTouch = new Map();
  const touch = store.touch.bind(store);
  store.touch = (sid, data, cb) => {
    const now = Date.now();
    if (now - (lastTouch.get(sid) ?? 0) < TOUCH_EVERY_MS) return cb?.();
    if (lastTouch.size > 20_000) for (const [k, t] of lastTouch) if (now - t >= TOUCH_EVERY_MS) lastTouch.delete(k);
    lastTouch.set(sid, now);
    return touch(sid, data, cb);
  };

  app.use(
    session({
      name: "hrms.sid",
      secret: env.SESSION_SECRET,
      store,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      proxy: env.isProd,
      cookie: {
        httpOnly: true,
        secure: env.cookieSecure,
        sameSite: "lax",
        maxAge: env.SESSION_IDLE_MINUTES * 60 * 1000,
      },
    })
  );

  app.use("/api", apiLimiter);
  app.use("/api", loadUser);
  app.use("/api", csrfProtection);
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.use("/api/auth", require("./modules/auth/auth.routes"));
  app.use("/api/companies", requireAuth, require("./modules/companies/companies.routes"));
  app.use("/api/companies", requireAuth, require("./modules/company-scope"));
  app.use("/api/hr-accounts", requireAuth, require("./modules/hr-accounts/hrAccounts.routes"));
  app.use("/api/notifications", requireAuth, require("./modules/notifications/notifications.routes"));

  app.use("/api", notFoundHandler);

  // Production: serve the built React app from the same origin.
  if (env.isProd && fs.existsSync(path.join(env.clientDist, "index.html"))) {
    const pageCsp = helmet.contentSecurityPolicy({
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
        fontSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        // nginx handles https; forcing upgrades would break a plain-http trial on the office network.
        upgradeInsecureRequests: null,
      },
    });
    // Hashed files under /assets never change, so browsers can keep them for a year.
    app.use("/assets", express.static(path.join(env.clientDist, "assets"), { immutable: true, maxAge: "1y", index: false }));
    app.use(express.static(env.clientDist, { index: false, maxAge: "1h" }));
    // Every other page is the single-page app; the router takes it from there.
    app.get(/^(?!\/api(\/|$)).*/, pageCsp, (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(env.clientDist, "index.html"));
    });
  }

  app.use(errorHandler);

  app.locals.sessionStore = store;
  return app;
}

module.exports = { createApp };
