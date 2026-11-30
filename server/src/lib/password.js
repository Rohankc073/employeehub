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

const hashPassword = (plain) => bcrypt.hash(plain, ROUNDS);
const verifyPassword = (plain, hash) => bcrypt.compare(plain, hash || DUMMY_HASH);

module.exports = { hashPassword, verifyPassword, passwordSchema };
