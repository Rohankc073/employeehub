const { AppError } = require("../lib/errors");
const logger = require("../lib/logger");

function notFoundHandler(req, res) {
  res.status(404).json({ error: { code: "NOT_FOUND", message: `No route for ${req.method} ${req.path}` } });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }

  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: { code: "BAD_JSON", message: "The request body is not valid JSON." } });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: { code: "TOO_LARGE", message: "The request is too large." } });
  }
  if (err.code === "ER_DUP_ENTRY") {
    return res.status(409).json({ error: { code: "DUPLICATE", message: "A record with these details already exists." } });
  }

  (req.log || logger).error({ err }, "unhandled error");
  res.status(500).json({ error: { code: "INTERNAL", message: "Something went wrong on our side. Try again.", requestId: req.id } });
}

module.exports = { notFoundHandler, errorHandler };
