const bcrypt = require("bcrypt");
const { z } = require("zod");
const env = require("../config/env");

const ROUNDS = env.isTest ? 4 : 12;

// A pre-computed hash used to keep login timing the same whether or not the email exists.
const DUMMY_HASH = bcrypt.hashSync("timing-equaliser", ROUNDS);

const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(72, "Use 72 characters or fewer.")
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v), "Use both upper and lower case letters.")
  .refine((v) => /\d/.test(v), "Include at least one number.");

// bcrypt runs on Node's small background thread pool, which gzip and session ids also use.
// When many people sign in at once, unlimited bcrypt jobs would fill every thread and stall
// all other requests behind them. So at most (pool size - 2) password checks run at a time;
// extra sign-ins wait their turn and everything else stays quick.
const THREADS = Number(process.env.UV_THREADPOOL_SIZE) || 4;
const MAX_AT_ONCE = Math.max(1, THREADS - 2);
let running = 0;
const waiting = [];

async function limited(job) {
  if (running >= MAX_AT_ONCE) await new Promise((resolve) => waiting.push(resolve));
  running++;
  try {
    return await job();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

const hashPassword = (plain) => limited(() => bcrypt.hash(plain, ROUNDS));
const verifyPassword = (plain, hash) => limited(() => bcrypt.compare(plain, hash || DUMMY_HASH));

module.exports = { hashPassword, verifyPassword, passwordSchema };
