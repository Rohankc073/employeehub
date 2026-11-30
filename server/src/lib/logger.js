const pino = require("pino");
const env = require("../config/env");

const logger = pino({
  level: env.isTest ? "silent" : env.isProd ? "info" : "debug",
  redact: {
    paths: ["req.headers.cookie", "req.headers.authorization", "req.headers['x-csrf-token']", "*.password", "*.password_hash"],
    censor: "[redacted]",
  },
  transport: env.isProd || env.isTest ? undefined : { target: "pino-pretty", options: { colorize: true, translateTime: "HH:MM:ss" } },
});

module.exports = logger;
