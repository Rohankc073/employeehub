// Employee exits: start → work through the checklist → complete (or cancel).
// The checklist always includes every asset the person still holds; ticking one of those
// lines records the asset as given back (unticking undoes it).
const express = require("express");
const { z } = require("zod");
const { pool, withTransaction } = require("../../db/pool");
const { validate, numericParam } = require("../../lib/validate");
const { listQuerySchema, likeTerm, pageMeta } = require("../../lib/pagination");
const { audit, diff } = require("../../lib/audit");
const { badRequest, conflict, notFound } = require("../../lib/errors");
const { giveBack, undoGiveBack } = require("../assets/handback");

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EXIT_TYPES = ["resignation", "termination", "end_of_contract", "absconding", "retirement", "death", "other"];

// Added to every new exit alongside the asset lines; HR can remove or add lines.
const DEFAULT_ITEMS = ["Work handed over", "Final settlement paid"];

const exitBody = {
  exit_type: z.enum(EXIT_TYPES, { message: "Pick why they're leaving." }),
  notice_date: z.string().regex(DATE, "Pick the date notice was given."),
  last_working_day: z.string().regex(DATE, "Pick the last working day."),
  reason: z
    .string()
    .trim()
    .max(1000)
    .nullish()
    .transform((v) => v || null),
};
const datesInOrder = (v) => !v.notice_date || !v.last_working_day || v.last_working_day >= v.notice_date;
const datesMessage = { path: ["last_working_day"], message: "Last working day can't be before the notice date." };

// Notice date is optional when starting: it defaults to today (or the last day, if that's earlier).
const startSchema = z
  .object({ ...exitBody, notice_date: exitBody.notice_date.optional() })
  .transform((v) => {
    const today = new Date().toISOString().slice(0, 10);
    return { ...v, notice_date: v.notice_date || (v.last_working_day < today ? v.last_working_day : today) };
  })
  .refine(datesInOrder, datesMessage);
const updateSchema = z.object(exitBody).partial().refine(datesInOrder, datesMessage);

/** Add a checklist line for any asset the person holds that isn't on the list yet. */
async function syncAssetItems(conn, exit) {
  const [open] = await conn.query(
    `SELECT aa.id, a.asset_tag, a.type, a.brand, a.model, a.sim_provider
     FROM asset_assignments aa JOIN assets a ON a.id = aa.asset_id
     LEFT JOIN exit_checklist_items i ON i.exit_id = ? AND i.asset_assignment_id = aa.id
     WHERE aa.employee_id = ? AND aa.returned_on IS NULL AND i.id IS NULL`,
    [exit.id, exit.employee_id]
  );
  for (const a of open) {
    const name = a.type === "sim" && a.sim_provider ? `${a.sim_provider} SIM` : [a.brand, a.model].filter(Boolean).join(" ") || a.type.replace("_", " ");
    await conn.query("INSERT IGNORE INTO exit_checklist_items SET ?", [
      { exit_id: exit.id, company_id: exit.company_id, kind: "asset", asset_assignment_id: a.id, title: `Return ${name} (${a.asset_tag})`, sort_order: 0 },
    ]);
  }
}

async function loadItems(conn, exitId) {
  const [items] = await conn.query(
    `SELECT i.id, i.kind, i.title, i.remarks, i.sort_order, i.asset_assignment_id,
            u.name AS done_by_name,
            CASE WHEN i.kind = 'asset' THEN aa.returned_on IS NOT NULL ELSE i.is_done END AS is_done,
            CASE WHEN i.kind = 'asset' THEN aa.returned_on ELSE DATE(i.done_at) END AS done_on,
            a.id AS asset_id, a.asset_tag, a.type AS asset_type, a.brand, a.model, a.sim_provider, a.status AS asset_status, a.condition,
            aa.condition_in, e.full_name AS assigned_to_name
     FROM exit_checklist_items i
     LEFT JOIN asset_assignments aa ON aa.id = i.asset_assignment_id
     LEFT JOIN assets a ON a.id = aa.asset_id
     LEFT JOIN employees e ON e.id = aa.employee_id
     LEFT JOIN users u ON u.id = i.done_by
     WHERE i.exit_id = ?
     ORDER BY i.kind = 'custom', i.sort_order, i.id`,
    [exitId]
  );
  return items.map((i) => ({ ...i, is_done: Boolean(i.is_done) }));
}

async function findExit(conn, companyId, exitId, lock = false) {
  const [[exit]] = await conn.query(`SELECT * FROM employee_exits WHERE id = ? AND company_id = ?${lock ? " FOR UPDATE" : ""}`, [exitId, companyId]);
  if (!exit) throw notFound("Exit");
  return exit;
}

async function exitPayload(conn, exit) {
  if (exit.status === "in_progress") await syncAssetItems(conn, exit);
  const items = await loadItems(conn, exit.id);
  const [[people]] = await conn.query(
    `SELECT e.full_name, e.employee_code, e.status AS employee_status, ui.name AS initiated_by_name, uc.name AS completed_by_name
     FROM employees e LEFT JOIN users ui ON ui.id = ? LEFT JOIN users uc ON uc.id = ? WHERE e.id = ?`,
    [exit.initiated_by, exit.completed_by, exit.employee_id]
  );
  const done = items.filter((i) => i.is_done).length;
  return { ...exit, open_flag: undefined, ...people, items, progress: { done, total: items.length }, can_complete: exit.status === "in_progress" && done === items.length };
}

const ensureInProgress = (exit) => {
  if (exit.status !== "in_progress") throw conflict(`This exit is already ${exit.status === "completed" ? "completed" : "cancelled"}.`);
};

// ----- /employees/:employeeId/exit -----------------------------------------------------

const employeeRouter = express.Router({ mergeParams: true });

/** The open exit for this employee, or their most recent one. */
employeeRouter.get("/", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const [[exit]] = await pool.query(
    "SELECT * FROM employee_exits WHERE employee_id = ? AND company_id = ? ORDER BY status = 'in_progress' DESC, id DESC LIMIT 1",
    [req.params.employeeId, companyId]
  );
  if (!exit) return res.json({ data: null });
  res.json({ data: await exitPayload(pool, exit) });
});

employeeRouter.post("/", validate(startSchema), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const employeeId = Number(req.params.employeeId);
  const body = req.valid.body;

  const exitId = await withTransaction(async (conn) => {
    const [[emp]] = await conn.query("SELECT id, full_name, status, joining_date FROM employees WHERE id = ? AND company_id = ? FOR UPDATE", [employeeId, companyId]);
    if (!emp) throw notFound("Employee");
    if (emp.status === "on_notice") throw conflict(`${emp.full_name} is already leaving.`);
    if (emp.status !== "active") throw badRequest("Only active employees can be taken through an exit.");
    if (emp.joining_date && body.last_working_day < emp.joining_date) {
      throw badRequest("Last working day is before they joined.", { fields: { last_working_day: `They joined on ${emp.joining_date}.` } });
    }

    const [r] = await conn.query("INSERT INTO employee_exits SET ?", [{ ...body, company_id: companyId, employee_id: employeeId, initiated_by: req.user.id }]);
    const exit = { id: r.insertId, company_id: companyId, employee_id: employeeId };
    await syncAssetItems(conn, exit);
    if (DEFAULT_ITEMS.length) {
      await conn.query("INSERT INTO exit_checklist_items (exit_id, company_id, kind, title, sort_order) VALUES ?", [
        DEFAULT_ITEMS.map((t, i) => [exit.id, companyId, "custom", t, i + 1]),
      ]);
    }
    await conn.query("UPDATE employees SET status = 'on_notice', last_working_day = ?, updated_by = ? WHERE id = ?", [body.last_working_day, req.user.id, employeeId]);
    await audit(req, { action: "start", entityType: "exit", entityId: exit.id, companyId, summary: `${emp.full_name}: ${body.exit_type}, last day ${body.last_working_day}` }, conn);
    return exit.id;
  });

  res.status(201).json({ data: await exitPayload(pool, await findExit(pool, companyId, exitId)) });
});

// ----- /exits ---------------------------------------------------------------------------

const router = express.Router({ mergeParams: true });
router.param("exitId", numericParam);
router.param("itemId", numericParam);

const listSchema = listQuerySchema(["last_working_day", "created_at", "full_name"], {
  status: z.enum(["in_progress", "completed", "cancelled", "all"]).default("in_progress"),
});

router.get("/", validate(listSchema, "query"), async (req, res) => {
  const { page, pageSize, q, sort, order, status } = req.valid.query;
  const where = ["x.company_id = ?"];
  const params = [Number(req.params.companyId)];
  if (status !== "all") (where.push("x.status = ?"), params.push(status));
  if (q) {
    const t = likeTerm(q);
    where.push("(e.full_name LIKE ? OR e.employee_code LIKE ?)");
    params.push(t, t);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const sortCol = sort === "full_name" ? "e.full_name" : `x.${sort}`;

  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM employee_exits x JOIN employees e ON e.id = x.employee_id ${whereSql}`, params);
  const [rows] = await pool.query(
    `SELECT x.id, x.employee_id, x.status, x.exit_type, x.notice_date, x.last_working_day, x.completed_at,
            e.full_name, e.employee_code, g.name AS designation_name,
            (SELECT COUNT(*) FROM exit_checklist_items i WHERE i.exit_id = x.id) AS items_total,
            (SELECT COUNT(*) FROM exit_checklist_items i LEFT JOIN asset_assignments aa ON aa.id = i.asset_assignment_id
               WHERE i.exit_id = x.id AND (CASE WHEN i.kind = 'asset' THEN aa.returned_on IS NOT NULL ELSE i.is_done END)) AS items_done,
            (SELECT COUNT(*) FROM asset_assignments aa WHERE aa.employee_id = x.employee_id AND aa.returned_on IS NULL) AS assets_held
     FROM employee_exits x
     JOIN employees e ON e.id = x.employee_id
     LEFT JOIN designations g ON g.id = e.designation_id
     ${whereSql}
     ORDER BY ${sortCol} ${order === "desc" ? "DESC" : "ASC"}, x.id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize]
  );
  res.json({ data: rows, meta: pageMeta({ page, pageSize }, total) });
});

router.get("/:exitId", async (req, res) => {
  res.json({ data: await exitPayload(pool, await findExit(pool, Number(req.params.companyId), req.params.exitId)) });
});

router.patch("/:exitId", validate(updateSchema), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const exit = await withTransaction(async (conn) => {
    const before = await findExit(conn, companyId, req.params.exitId, true);
    if (before.status === "cancelled") throw conflict("This exit was cancelled, so it can't be edited.");
    const merged = { ...before, ...req.valid.body };
    if (merged.last_working_day < merged.notice_date) throw badRequest(datesMessage.message, { fields: { last_working_day: datesMessage.message } });
    await conn.query("UPDATE employee_exits SET ? WHERE id = ?", [req.valid.body, before.id]);
    if (req.valid.body.last_working_day) {
      await conn.query("UPDATE employees SET last_working_day = ? WHERE id = ?", [req.valid.body.last_working_day, before.employee_id]);
    }
    await audit(req, { action: "update", entityType: "exit", entityId: before.id, companyId, changes: diff(before, req.valid.body) }, conn);
    return findExit(conn, companyId, before.id);
  });
  res.json({ data: await exitPayload(pool, exit) });
});

const itemTitle = z.string().trim().min(1, "Describe the task.").max(200);

router.post("/:exitId/items", validate(z.object({ title: itemTitle })), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const exit = await findExit(pool, companyId, req.params.exitId);
  ensureInProgress(exit);
  const [[{ next }]] = await pool.query("SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM exit_checklist_items WHERE exit_id = ?", [exit.id]);
  await pool.query("INSERT INTO exit_checklist_items SET ?", [{ exit_id: exit.id, company_id: companyId, kind: "custom", title: req.valid.body.title, sort_order: next }]);
  res.status(201).json({ data: await exitPayload(pool, exit) });
});

async function findItem(conn, exit, itemId) {
  const [[item]] = await conn.query("SELECT * FROM exit_checklist_items WHERE id = ? AND exit_id = ?", [itemId, exit.id]);
  if (!item) throw notFound("Checklist item");
  return item;
}

router.patch(
  "/:exitId/items/:itemId",
  validate(z.object({ is_done: z.boolean().optional(), remarks: z.string().trim().max(500).nullish(), title: itemTitle.optional() })),
  async (req, res) => {
    const companyId = Number(req.params.companyId);
    const exit = await findExit(pool, companyId, req.params.exitId);
    ensureInProgress(exit);
    const item = await findItem(pool, exit, req.params.itemId);
    const { is_done, remarks, title } = req.valid.body;
    if (item.kind === "asset") {
      if (is_done === undefined) throw badRequest("Asset lines can only be ticked or unticked.");
      await withTransaction((conn) => (is_done ? giveBack(conn, req, companyId, item.asset_assignment_id) : undoGiveBack(conn, req, companyId, item.asset_assignment_id)));
      return res.json({ data: await exitPayload(pool, exit) });
    }
    const changes = {};
    if (title !== undefined) changes.title = title;
    if (remarks !== undefined) changes.remarks = remarks || null;
    if (is_done !== undefined) Object.assign(changes, { is_done: is_done ? 1 : 0, done_by: is_done ? req.user.id : null, done_at: is_done ? new Date() : null });
    if (Object.keys(changes).length) await pool.query("UPDATE exit_checklist_items SET ? WHERE id = ?", [changes, item.id]);
    if (is_done !== undefined) {
      await audit(req, { action: is_done ? "tick" : "untick", entityType: "exit", entityId: exit.id, companyId, summary: item.title });
    }
    res.json({ data: await exitPayload(pool, exit) });
  }
);

router.delete("/:exitId/items/:itemId", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const exit = await findExit(pool, companyId, req.params.exitId);
  ensureInProgress(exit);
  const item = await findItem(pool, exit, req.params.itemId);
  if (item.kind === "asset") throw badRequest("Asset lines stay until the asset is given back.");
  await pool.query("DELETE FROM exit_checklist_items WHERE id = ?", [item.id]);
  res.json({ data: await exitPayload(pool, exit) });
});

/** Finish the exit. Refused while any checklist line is open or any asset is still with them. */
router.post("/:exitId/complete", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const exitId = await withTransaction(async (conn) => {
    const exit = await findExit(conn, companyId, req.params.exitId, true);
    ensureInProgress(exit);
    await syncAssetItems(conn, exit);
    const items = await loadItems(conn, exit.id);
    const open = items.filter((i) => !i.is_done);
    if (open.length) {
      throw conflict(`Finish the checklist first: ${open.length} item${open.length === 1 ? "" : "s"} still open (${open.map((i) => i.title).slice(0, 3).join(", ")}${open.length > 3 ? "…" : ""}).`);
    }
    await conn.query("UPDATE employee_exits SET status = 'completed', completed_by = ?, completed_at = UTC_TIMESTAMP() WHERE id = ?", [req.user.id, exit.id]);
    await conn.query("UPDATE employees SET status = 'exited', last_working_day = ?, updated_by = ? WHERE id = ?", [exit.last_working_day, req.user.id, exit.employee_id]);
    await audit(req, { action: "complete", entityType: "exit", entityId: exit.id, companyId, summary: `Employee ${exit.employee_id} exited` }, conn);
    return exit.id;
  });
  res.json({ data: await exitPayload(pool, await findExit(pool, companyId, exitId)) });
});

/**
 * Make the person active again: they're staying (resignation withdrawn) or they came back
 * after the exit was completed. Same employee record and ID.
 */
router.post("/:exitId/cancel", validate(z.object({ reason: z.string().trim().max(500).optional() })), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const exitId = await withTransaction(async (conn) => {
    const exit = await findExit(conn, companyId, req.params.exitId, true);
    if (exit.status === "cancelled") throw conflict("This exit is already cancelled.");
    // A newer exit may exist after this one; only the latest can be undone.
    const [[newer]] = await conn.query("SELECT id FROM employee_exits WHERE employee_id = ? AND id > ? AND status <> 'cancelled' LIMIT 1", [exit.employee_id, exit.id]);
    if (newer) throw conflict("There's a newer exit for this person. Undo that one instead.");
    await conn.query("UPDATE employee_exits SET status = 'cancelled', cancelled_by = ?, cancelled_at = UTC_TIMESTAMP(), cancel_reason = ? WHERE id = ?", [
      req.user.id,
      req.valid.body.reason || null,
      exit.id,
    ]);
    await conn.query("UPDATE employees SET status = 'active', last_working_day = NULL, updated_by = ? WHERE id = ?", [req.user.id, exit.employee_id]);
    await audit(req, { action: exit.status === "completed" ? "reactivate" : "cancel", entityType: "exit", entityId: exit.id, companyId, summary: req.valid.body.reason }, conn);
    return exit.id;
  });
  res.json({ data: await exitPayload(pool, await findExit(pool, companyId, exitId)) });
});

module.exports = { router, employeeRouter, EXIT_TYPES };
