const { pool } = require("../db/pool");
const logger = require("./logger");

/**
 * Record who did what. Never throws: an audit failure is logged but
 * does not fail the user's request.
 */
async function audit(req, { action, entityType, entityId = null, companyId = null, summary = null, changes = null }, conn = pool) {
  try {
    await conn.query(
      `INSERT INTO audit_logs (actor_id, company_id, action, entity_type, entity_id, summary, changes, ip, user_agent, request_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user?.id ?? null,
        companyId,
        action,
        entityType,
        entityId,
        summary?.slice(0, 255) ?? null,
        changes ? JSON.stringify(changes) : null,
        req.ip ?? null,
        req.get?.("user-agent")?.slice(0, 255) ?? null,
        req.id ?? null,
      ]
    );
  } catch (err) {
    logger.error({ err, action, entityType }, "audit write failed");
  }
}

/** Return only the fields whose values actually changed: { field: [before, after] } */
function diff(before, after) {
  const out = {};
  for (const key of Object.keys(after)) {
    const a = before?.[key] ?? null;
    const b = after[key] ?? null;
    if (String(a) !== String(b)) out[key] = [a, b];
  }
  return out;
}

module.exports = { audit, diff };
