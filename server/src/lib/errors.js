class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (message, details) => new AppError(400, "BAD_REQUEST", message, details);
const unauthorized = (message = "Please sign in to continue.") => new AppError(401, "UNAUTHORIZED", message);
const forbidden = (message = "You don't have access to this.") => new AppError(403, "FORBIDDEN", message);
const notFound = (what = "Record") => new AppError(404, "NOT_FOUND", `${what} not found.`);
const conflict = (message) => new AppError(409, "CONFLICT", message);

module.exports = { AppError, badRequest, unauthorized, forbidden, notFound, conflict };
