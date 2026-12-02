const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "../../.env"), quiet: true });
const { z } = require("zod");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_ORIGIN: z.string().default("http://localhost:5173"),

  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().default(""),
  DB_NAME: z.string().min(1),
  DB_POOL_SIZE: z.coerce.number().int().positive().default(10),

  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  SESSION_IDLE_MINUTES: z.coerce.number().int().positive().default(480),

  // 64 hex chars (32 bytes). Encrypts Aadhaar and bank account numbers. Never change it
  // once data exists, or those fields can no longer be read. Back it up with the database.
  ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/i, "ENCRYPTION_KEY must be 64 hex characters (openssl rand -hex 32)"),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(10),
  // Where uploaded documents are kept. Point it at a bigger disk when they outgrow this one
  // (move the existing files there first). Empty: server/storage/uploads.
  UPLOAD_DIR: z.string().optional().default(""),

  // Session cookie only over HTTPS. Defaults to on in production; set "false" only to try
  // the app over plain http on the office network before nginx/HTTPS is in front of it.
  COOKIE_SECURE: z.enum(["true", "false"]).optional(),
  // "false" when the app is opened directly (no nginx in front), so clients cannot fake their IP.
  TRUST_PROXY: z.enum(["true", "false"]).optional(),
  // Hour (each office's local time, 0-23) after which HR is reminded that today's attendance isn't done.
  ATTENDANCE_REMINDER_HOUR: z.coerce.number().int().min(0).max(23).default(18),

  GEMINI_API_KEY: z.string().optional().default(""),
  GEMINI_MODEL: z.string().default("gemini-2.5-flash"),

  // Chrome/Chromium used to turn letters into PDFs.
  CHROME_PATH: z
    .string()
    .default(process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "/usr/bin/chromium"),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid environment configuration:");
  for (const issue of parsed.error.issues) console.error(`  ${issue.path.join(".")}: ${issue.message}`);
  process.exit(1);
}

const env = parsed.data;

module.exports = {
  ...env,
  isProd: env.NODE_ENV === "production",
  isTest: env.NODE_ENV === "test",
  clientOrigins: env.CLIENT_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean),
  uploadDir: env.UPLOAD_DIR
    ? path.resolve(env.UPLOAD_DIR)
    : path.join(__dirname, env.NODE_ENV === "test" ? "../../storage/test-uploads" : "../../storage/uploads"),
  trustProxy: env.TRUST_PROXY ? env.TRUST_PROXY === "true" : env.NODE_ENV === "production",
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === "true" : env.NODE_ENV === "production",
  // The built web app (client/dist). In production the API serves it too, so one process
  // and one nginx proxy rule cover everything.
  clientDist: path.join(__dirname, "../../../client/dist"),
};
