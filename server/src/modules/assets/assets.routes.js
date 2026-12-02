// Assets are recorded as things given to employees: "gave X to Y" and later "took X back".
// The same physical item (same IMEI / serial / SIM number / card number) keeps one record,
// so giving it to someone else later adds to its history instead of creating a duplicate.
const express = require("express");
const { z } = require("zod");
const { pool, withTransaction } = require("../../db/pool");
const { validate, numericParam } = require("../../lib/validate");
const { listQuerySchema, likeTerm, pageMeta } = require("../../lib/pagination");
const { audit, diff } = require("../../lib/audit");
const { badRequest, conflict, notFound } = require("../../lib/errors");
const { giveBack, undoGiveBack } = require("./handback");

const router = express.Router({ mergeParams: true });
router.param("assetId", numericParam);

const TYPES = ["laptop", "phone", "sim", "id_card", "other"];
const CONDITIONS = ["new", "good", "fair", "damaged"];
const PREFIX = { laptop: "LAP", phone: "PHN", sim: "SIM", id_card: "IDC", other: "AST" };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const text = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const date = z
  .union([z.literal(""), z.string().regex(DATE, "Use a valid date.")])
  .nullish()
  .transform((v) => v || null);
const digits = (re, message) =>
  z
    .union([z.literal(""), z.string().transform((v) => v.replace(/[\s-]/g, "")).pipe(z.string().regex(re, message))])
    .nullish()
    .transform((v) => v || null);

const assetFields = {
  type: z.enum(TYPES, { message: "Pick the asset type." }),
  asset_tag: z
    .union([z.literal(""), z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,30}$/, "Use letters, numbers and dashes.")])
    .nullish()
    .transform((v) => v || null),
  brand: text(80),
  model: text(120),
  serial_number: text(80),
  imei: digits(/^\d{15}$/, "IMEI has 15 digits."),
  imei2: digits(/^\d{15}$/, "IMEI has 15 digits."),
  sim_number: digits(/^\+?\d{7,15}$/, "Enter the mobile number with its country code, e.g. +971 50 123 4567 or +91 98765 43210."),
  sim_provider: text(60),
  sim_iccid: digits(/^\d{18,22}$/, "ICCID has 18–22 digits."),
  id_card_number: text(40),
  specs: text(255),
  purchase_date: date,
  purchase_cost: z
    .union([z.literal(""), z.coerce.number().min(0, "Cost can't be negative.").max(99999999)])
    .nullish()
    .transform((v) => (v === "" || v == null ? null : v)),
  warranty_until: date,
  notes: text(2000),
};

const handover = {
  employee_id: z.coerce.number({ message: "Pick who gets this." }).int().positive("Pick who gets this."),
  assigned_on: z.string().regex(DATE, "Pick the hand-over date."),
  condition: z.enum(CONDITIONS).default("good"),
  handover_notes: text(500),
};

const giveSchema = z.object({ ...assetFields, ...handover });
const updateSchema = z.object(assetFields).partial();

const UNIQUE_LABELS = {
  uq_assets_company_tag: ["asset_tag", "Another asset already has this tag."],
  uq_assets_company_serial: ["serial_number", "Another asset already has this serial number."],
  uq_assets_company_imei: ["imei", "Another phone already has this IMEI."],
  uq_assets_company_sim: ["sim_number", "Another SIM already has this number."],
};

function rethrowDuplicate(err) {
  if (err.code !== "ER_DUP_ENTRY") throw err;
  const key = Object.keys(UNIQUE_LABELS).find((k) => err.message.includes(k));
  if (!key) throw conflict("An asset with these details already exists.");
  const [field, message] = UNIQUE_LABELS[key];
  throw badRequest(message, { fields: { [field]: message } });
}

const SELECT = `
  SELECT a.*, aa.id AS assignment_id, aa.employee_id AS assigned_employee_id, aa.assigned_on,
         e.full_name AS assigned_to_name, e.employee_code AS assigned_to_code, e.status AS assigned_to_status
  FROM assets a
  LEFT JOIN asset_assignments aa ON aa.asset_id = a.id AND aa.returned_on IS NULL
  LEFT JOIN employees e ON e.id = aa.employee_id`;

async function findAsset(companyId, assetId, conn = pool, lock = false) {
  const [rows] = await conn.query(`${SELECT} WHERE a.id = ? AND a.company_id = ?${lock ? " FOR UPDATE" : ""}`, [assetId, companyId]);
  if (!rows[0]) throw notFound("Asset");
  return rows[0];
}

async function nextTag(conn, companyId, type) {
  const [[c]] = await conn.query("SELECT next_asset_seq FROM companies WHERE id = ? FOR UPDATE", [companyId]);
  let seq = c.next_asset_seq;
  for (;;) {
    const tag = `${PREFIX[type]}-${String(seq).padStart(4, "0")}`;
    seq += 1;
    const [[taken]] = await conn.query("SELECT id FROM assets WHERE company_id = ? AND asset_tag = ?", [companyId, tag]);
    if (!taken) {
      await conn.query("UPDATE companies SET next_asset_seq = ? WHERE id = ?", [seq, companyId]);
      return tag;
    }
  }
}

async function currentEmployee(conn, companyId, employeeId) {
  const [[emp]] = await conn.query("SELECT id, full_name, status FROM employees WHERE id = ? AND company_id = ?", [employeeId, companyId]);
  if (!emp) throw badRequest("That person isn't in this company.", { fields: { employee_id: "Pick someone from this company." } });
  if (!["active", "on_notice"].includes(emp.status)) {
    throw badRequest("Assets can only be given to current employees.", { fields: { employee_id: "Only current employees can receive assets." } });
  }
  return emp;
}

async function openAssignment(conn, req, companyId, asset, emp, { assigned_on, condition, handover_notes }) {
  await conn.query("INSERT INTO asset_assignments SET ?", [
    { company_id: companyId, asset_id: asset.id, employee_id: emp.id, assigned_on, condition_out: condition, assign_notes: handover_notes, assigned_by: req.user.id },
  ]);
  await conn.query("UPDATE assets SET status = 'assigned', `condition` = ?, updated_by = ? WHERE id = ?", [condition, req.user.id, asset.id]);
  await audit(req, { action: "assign", entityType: "asset", entityId: asset.id, companyId, summary: `${asset.asset_tag} → ${emp.full_name}`, changes: { employee_id: [null, emp.id] } }, conn);
}

/** An existing record for the same physical item, matched on its identifying numbers. */
async function findSameItem(conn, companyId, input) {
  const checks = [
    ["imei", input.imei],
    ["serial_number", input.serial_number],
    ["sim_number", input.sim_number],
    ["id_card_number", input.type === "id_card" ? input.id_card_number : null],
    ["asset_tag", input.asset_tag],
  ].filter(([, v]) => v);
  for (const [col, value] of checks) {
    const [[row]] = await conn.query(`SELECT id FROM assets WHERE company_id = ? AND ${col} = ? FOR UPDATE`, [companyId, value]);
    if (row) return findAsset(companyId, row.id, conn, true);
  }
  return null;
}

const listSchema = listQuerySchema(["assigned_on", "created_at", "asset_tag", "type"], {
  type: z.enum(TYPES).optional(),
  status: z.enum(["assigned", "returned", "lost", "all"]).default("assigned"),
});

router.get("/", validate(listSchema, "query"), async (req, res) => {
  const { page, pageSize, q, sort, order, type, status } = req.valid.query;
  const where = ["a.company_id = ?"];
  const params = [Number(req.params.companyId)];
  if (type) (where.push("a.type = ?"), params.push(type));
  if (status !== "all") (where.push("a.status = ?"), params.push(status));
  if (q) {
    const t = likeTerm(q);
    where.push(
      "(a.asset_tag LIKE ? OR a.brand LIKE ? OR a.model LIKE ? OR a.serial_number LIKE ? OR a.imei LIKE ? OR a.imei2 LIKE ? OR a.sim_number LIKE ? OR a.id_card_number LIKE ? OR e.full_name LIKE ? OR e.employee_code LIKE ?)"
    );
    params.push(t, t, t, t, t, t, t, t, t, t);
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const dir = order === "desc" ? "DESC" : "ASC";
  const orderSql = sort === "assigned_on" ? `aa.assigned_on IS NULL, aa.assigned_on ${dir}, a.updated_at DESC` : `a.${sort} ${dir}`;

  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM assets a
     LEFT JOIN asset_assignments aa ON aa.asset_id = a.id AND aa.returned_on IS NULL
     LEFT JOIN employees e ON e.id = aa.employee_id ${whereSql}`,
    params
  );
  // For returned items, show who had it last.
  const [rows] = await pool.query(
    `SELECT x.*, last.full_name AS last_holder_name, last.returned_on AS last_returned_on FROM (${SELECT} ${whereSql} ORDER BY ${orderSql}, a.id DESC LIMIT ? OFFSET ?) x
     LEFT JOIN LATERAL (
       SELECT e2.full_name, aa2.returned_on FROM asset_assignments aa2 JOIN employees e2 ON e2.id = aa2.employee_id
       WHERE aa2.asset_id = x.id AND aa2.returned_on IS NOT NULL ORDER BY aa2.returned_on DESC, aa2.id DESC LIMIT 1
     ) last ON x.status <> 'assigned'`,
    [...params, pageSize, (page - 1) * pageSize]
  );
  res.json({ data: rows, meta: pageMeta({ page, pageSize }, total) });
});

/** Count of items currently with people, per type. */
router.get("/summary", async (req, res) => {
  const [rows] = await pool.query("SELECT type, status, COUNT(*) AS n FROM assets WHERE company_id = ? GROUP BY type, status", [req.params.companyId]);
  const summary = Object.fromEntries(TYPES.map((t) => [t, { assigned: 0, returned: 0, lost: 0 }]));
  for (const r of rows) summary[r.type][r.status] = Number(r.n);
  res.json({ data: summary });
});

/** Give an item to an employee. Creates the record, or reuses it if this exact item was given before. */
router.post("/", validate(giveSchema), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const { employee_id, assigned_on, condition, handover_notes, ...input } = req.valid.body;

  const id = await withTransaction(async (conn) => {
    const emp = await currentEmployee(conn, companyId, employee_id);
    let asset = await findSameItem(conn, companyId, input);

    try {
      if (asset) {
        if (asset.status === "assigned") {
          throw conflict(`This ${asset.type.replace("_", " ")} (${asset.asset_tag}) is already with ${asset.assigned_to_name}. Take it back first.`);
        }
        const details = Object.fromEntries(Object.entries(input).filter(([k, v]) => v !== null && k !== "asset_tag" && k !== "type"));
        if (Object.keys(details).length) await conn.query("UPDATE assets SET ?, updated_by = ? WHERE id = ?", [details, req.user.id, asset.id]);
      } else {
        const tag = input.asset_tag || (await nextTag(conn, companyId, input.type));
        const [r] = await conn.query("INSERT INTO assets SET ?", [
          { ...input, asset_tag: tag, condition, status: "assigned", company_id: companyId, created_by: req.user.id, updated_by: req.user.id },
        ]);
        asset = { id: r.insertId, asset_tag: tag };
        await audit(req, { action: "create", entityType: "asset", entityId: r.insertId, companyId, summary: `${tag} ${input.brand ?? ""} ${input.model ?? ""}`.trim() }, conn);
      }
    } catch (err) {
      rethrowDuplicate(err);
    }

    await openAssignment(conn, req, companyId, asset, emp, { assigned_on, condition, handover_notes });
    return asset.id;
  });

  res.status(201).json({ data: await findAsset(companyId, id) });
});

router.get("/:assetId", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const asset = await findAsset(companyId, req.params.assetId);
  const [history] = await pool.query(
    `SELECT aa.id, aa.employee_id, e.full_name, e.employee_code, aa.assigned_on, aa.condition_out, aa.assign_notes,
            aa.returned_on, aa.condition_in, aa.return_notes, ub.name AS assigned_by_name, ur.name AS received_by_name
     FROM asset_assignments aa
     JOIN employees e ON e.id = aa.employee_id
     LEFT JOIN users ub ON ub.id = aa.assigned_by
     LEFT JOIN users ur ON ur.id = aa.received_by
     WHERE aa.asset_id = ? ORDER BY aa.assigned_on DESC, aa.id DESC LIMIT 200`,
    [asset.id]
  );
  res.json({ data: { ...asset, history } });
});

router.patch("/:assetId", validate(updateSchema), async (req, res) => {
  const companyId = Number(req.params.companyId);
  const before = await findAsset(companyId, req.params.assetId);
  const changes = { ...req.valid.body };
  delete changes.type;
  if ("asset_tag" in changes && !changes.asset_tag) delete changes.asset_tag;
  if (Object.keys(changes).length) {
    try {
      await pool.query("UPDATE assets SET ?, updated_by = ? WHERE id = ?", [changes, req.user.id, before.id]);
    } catch (err) {
      rethrowDuplicate(err);
    }
  }
  await audit(req, { action: "update", entityType: "asset", entityId: before.id, companyId, summary: before.asset_tag, changes: diff(before, changes) });
  res.json({ data: await findAsset(companyId, before.id) });
});

/** Give a returned item to someone (again). */
router.post("/:assetId/assign", validate(z.object(handover)), async (req, res) => {
  const companyId = Number(req.params.companyId);
  await withTransaction(async (conn) => {
    const asset = await findAsset(companyId, req.params.assetId, conn, true);
    if (asset.status === "assigned") throw conflict(`${asset.asset_tag} is already with ${asset.assigned_to_name}. Take it back first.`);
    const emp = await currentEmployee(conn, companyId, req.valid.body.employee_id);
    await openAssignment(conn, req, companyId, asset, emp, req.valid.body);
  });
  res.json({ data: await findAsset(companyId, req.params.assetId) });
});

const returnSchema = z.object({
  // Both optional so a one-click "Given back" works: today, same condition.
  returned_on: z.union([z.literal(""), z.string().regex(DATE, "Pick the return date.")]).optional(),
  condition: z.enum(CONDITIONS, { message: "Pick the condition it came back in." }).optional(),
  // "lost" closes the hand-over when the item never came back.
  outcome: z.enum(["returned", "lost"]).default("returned"),
  notes: text(500),
});

router.post("/:assetId/return", validate(returnSchema), async (req, res) => {
  const companyId = Number(req.params.companyId);
  await withTransaction(async (conn) => {
    const asset = await findAsset(companyId, req.params.assetId, conn, true);
    if (!asset.assignment_id) throw conflict(`${asset.asset_tag} isn't with anyone right now.`);
    await giveBack(conn, req, companyId, asset.assignment_id, req.valid.body);
  });
  res.json({ data: await findAsset(companyId, req.params.assetId) });
});

/** Undo the last "given back" (ticked by mistake). */
router.post("/:assetId/undo-return", async (req, res) => {
  const companyId = Number(req.params.companyId);
  await withTransaction(async (conn) => {
    const asset = await findAsset(companyId, req.params.assetId, conn, true);
    if (asset.assignment_id) throw conflict(`${asset.asset_tag} is already with ${asset.assigned_to_name}.`);
    const [[last]] = await conn.query("SELECT id FROM asset_assignments WHERE asset_id = ? ORDER BY id DESC LIMIT 1", [asset.id]);
    if (!last) throw conflict(`${asset.asset_tag} was never given to anyone.`);
    await undoGiveBack(conn, req, companyId, last.id);
  });
  res.json({ data: await findAsset(companyId, req.params.assetId) });
});

module.exports = router;
module.exports.TYPES = TYPES;
