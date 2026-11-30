const env = require("./config/env");
const logger = require("./lib/logger");
const { pool } = require("./db/pool");
const { createApp } = require("./app");
const { closeBrowser } = require("./modules/offers/pdf");

const app = createApp();
const server = app.listen(env.PORT, () => logger.info(`HRMS API listening on http://localhost:${env.PORT}`));

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received, shutting down`);

  // Stop accepting new connections, let in-flight requests finish, then close the DB.
  const force = setTimeout(() => process.exit(1), 10_000).unref();
  server.close(async () => {
    try {
      await app.locals.sessionStore.close();
    } catch {}
    await closeBrowser();
    await pool.end().catch(() => {});
    clearTimeout(force);
    process.exit(0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (err) => logger.error({ err }, "unhandled rejection"));
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "uncaught exception");
  shutdown("uncaughtException");
});
