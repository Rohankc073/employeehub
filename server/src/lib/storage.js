// File storage behind a tiny interface, so local disk can be swapped for S3 / R2 later
// without touching the routes. Keys never contain user input.
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const env = require("../config/env");

const root = env.uploadDir;

function resolveKey(key) {
  const full = path.resolve(root, key);
  if (!full.startsWith(path.resolve(root) + path.sep)) throw new Error("Invalid storage key");
  return full;
}

async function put(buffer, { companyId, ext }) {
  const key = path.posix.join(String(companyId), `${crypto.randomUUID()}${ext}`);
  const full = resolveKey(key);
  await fsp.mkdir(path.dirname(full), { recursive: true });
  await fsp.writeFile(full, buffer, { flag: "wx", mode: 0o640 });
  return key;
}

function read(key) {
  return fsp.readFile(resolveKey(key));
}

function stream(key) {
  return fs.createReadStream(resolveKey(key));
}

async function remove(key) {
  await fsp.rm(resolveKey(key), { force: true });
}

module.exports = { put, read, stream, remove };
