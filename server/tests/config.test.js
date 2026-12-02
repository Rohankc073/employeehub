// UPLOAD_DIR lets documents live on a bigger disk than the app; without it they stay in server/storage.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { execFileSync } = require("child_process");

const uploadDirWith = (extra) =>
  execFileSync(process.execPath, ["-e", "process.stdout.write(require('./src/config/env').uploadDir)"], {
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, NODE_ENV: "production", ...extra },
  }).toString();

test("documents go to UPLOAD_DIR when it is set", () => {
  assert.equal(uploadDirWith({ UPLOAD_DIR: "/mnt/bigdisk/employeehub-documents" }), "/mnt/bigdisk/employeehub-documents");
});

test("without UPLOAD_DIR they stay in server/storage/uploads", () => {
  assert.equal(uploadDirWith({ UPLOAD_DIR: "" }), path.join(__dirname, "../storage/uploads"));
});
