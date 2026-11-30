// "Given back" ticks, shared by the asset routes and the exit checklist.
// Ticking closes the open hand-over; unticking reopens the person's latest one, as long
// as the item hasn't been given to anyone since.
const { audit } = require("../../lib/audit");
const { badRequest, conflict, notFound } = require("../../lib/errors");

const todayIso = () => new Date().toISOString().slice(0, 10);

async function lockAssignment(conn, companyId, assignmentId) {
  const [[row]] = await conn.query(
    `SELECT aa.*, a.asset_tag, a.status AS asset_status, a.condition AS asset_condition, e.full_name, e.status AS employee_status
     FROM asset_assignments aa JOIN assets a ON a.id = aa.asset_id JOIN employees e ON e.id = aa.employee_id
     WHERE aa.id = ? AND aa.company_id = ? FOR UPDATE`,
    [assignmentId, companyId]
  );
  if (!row) throw notFound("Hand-over");
  return row;
}

/** Close a hand-over. Defaults: today, same condition it was in. */
async function giveBack(conn, req, companyId, assignmentId, { returned_on, condition, outcome = "returned", notes = null } = {}) {
  const aa = await lockAssignment(conn, companyId, assignmentId);
  if (aa.returned_on) throw conflict(`${aa.asset_tag} was already given back.`);
  const on = returned_on || (todayIso() < aa.assigned_on ? aa.assigned_on : todayIso());
  if (on < aa.assigned_on) {
    throw badRequest("Return date is before it was handed over.", { fields: { returned_on: `It was handed over on ${aa.assigned_on}.` } });
  }
  const cond = condition || aa.asset_condition;
  await conn.query("UPDATE asset_assignments SET returned_on = ?, condition_in = ?, return_notes = ?, received_by = ? WHERE id = ?", [on, cond, notes, req.user.id, aa.id]);
  await conn.query("UPDATE assets SET status = ?, `condition` = ?, updated_by = ? WHERE id = ?", [outcome, cond, req.user.id, aa.asset_id]);
  await audit(
    req,
    { action: outcome === "lost" ? "lost" : "return", entityType: "asset", entityId: aa.asset_id, companyId, summary: `${aa.asset_tag} ← ${aa.full_name}`, changes: { condition: [aa.asset_condition, cond] } },
    conn
  );
}

/** Undo a "given back": the person has it again. */
async function undoGiveBack(conn, req, companyId, assignmentId) {
  const aa = await lockAssignment(conn, companyId, assignmentId);
  if (!aa.returned_on) return;
  const [[later]] = await conn.query("SELECT id FROM asset_assignments WHERE asset_id = ? AND id > ? LIMIT 1", [aa.asset_id, aa.id]);
  if (later) throw conflict(`${aa.asset_tag} has been given to someone else since, so this can't be undone.`);
  if (!["active", "on_notice"].includes(aa.employee_status)) throw conflict(`${aa.full_name} no longer works here.`);
  await conn.query("UPDATE asset_assignments SET returned_on = NULL, condition_in = NULL, return_notes = NULL, received_by = NULL WHERE id = ?", [aa.id]);
  await conn.query("UPDATE assets SET status = 'assigned', updated_by = ? WHERE id = ?", [req.user.id, aa.asset_id]);
  await audit(req, { action: "undo_return", entityType: "asset", entityId: aa.asset_id, companyId, summary: `${aa.asset_tag} → ${aa.full_name}` }, conn);
}

module.exports = { giveBack, undoGiveBack };
