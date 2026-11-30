// Field-level encryption for sensitive numbers (Aadhaar, bank account).
// AES-256-GCM: confidentiality plus tamper detection. Format: v1.<iv>.<tag>.<ciphertext> (base64url).
const crypto = require("crypto");
const env = require("../config/env");

const key = Buffer.from(env.ENCRYPTION_KEY, "hex");

function encrypt(plain) {
  if (plain == null || plain === "") return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

function decrypt(token) {
  if (!token) return null;
  const [version, iv, tag, data] = token.split(".");
  if (version !== "v1") throw new Error("Unknown encryption version");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

module.exports = { encrypt, decrypt };
