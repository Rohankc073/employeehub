const express = require("express");
const { pool } = require("../../db/pool");

const router = express.Router();

// Liveness: the process is up.
router.get("/live", (_req, res) => res.json({ status: "ok" }));

// Readiness: the process can serve traffic (database reachable).
router.get("/ready", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", db: "ok" });
  } catch {
    res.status(503).json({ status: "degraded", db: "unreachable" });
  }
});

module.exports = router;
