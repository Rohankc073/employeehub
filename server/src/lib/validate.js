const { AppError } = require("./errors");

/**
 * Express middleware that validates req[source] against a zod schema and
 * replaces it with the parsed (trimmed, coerced) value on req.valid[source].
 */
function validate(schema, source = "body") {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      const fields = {};
      for (const issue of result.error.issues) {
        const key = issue.path.join(".") || "_";
        if (!fields[key]) fields[key] = issue.message;
      }
      return next(new AppError(422, "VALIDATION_ERROR", "Some fields need attention.", { fields }));
    }
    req.valid = req.valid || {};
    req.valid[source] = result.data;
    next();
  };
}

module.exports = { validate };

/** router.param handler: rejects non-numeric ids with a 404 before any query runs. */
function numericParam(req, _res, next, value) {
  if (!/^[1-9]\d{0,17}$/.test(value)) return next(new AppError(404, "NOT_FOUND", "Record not found."));
  next();
}

module.exports.numericParam = numericParam;
