// Departments and designations: simple per-company lists.
const express = require("express");
const { z } = require("zod");
const { pool } = require("../../db/pool");
const { validate, numericParam } = require("../../lib/validate");
const { audit } = require("../../lib/audit");
const { notFound, conflict } = require("../../lib/errors");

function lookupRouter(table, entityType, label) {
  const router = express.Router({ mergeParams: true });
  router.param("itemId", numericParam);
  const body = z.object({ name: z.string().trim().min(1, `Enter a ${label} name.`).max(120) });

  router.get("/", async (req, res) => {
    const [rows] = await pool.query(
      `SELECT t.id, t.name,
              (SELECT COUNT(*) FROM employees e WHERE e.${entityType}_id = t.id AND e.status IN ('active','on_notice','candidate')) AS employee_count
       FROM ${table} t WHERE t.company_id = ? ORDER BY t.name LIMIT 1000`,
      [req.params.companyId]
    );
    res.json({ data: rows });
  });

  router.post("/", validate(body), async (req, res) => {
    const companyId = Number(req.params.companyId);
    try {
      const [r] = await pool.query(`INSERT INTO ${table} (company_id, name) VALUES (?, ?)`, [companyId, req.valid.body.name]);
      await audit(req, { action: "create", entityType, entityId: r.insertId, companyId, summary: req.valid.body.name });
      res.status(201).json({ data: { id: r.insertId, name: req.valid.body.name, employee_count: 0 } });
    } catch (err) {
      if (err.code === "ER_DUP_ENTRY") throw conflict(`“${req.valid.body.name}” already exists.`);
      throw err;
    }
  });

  router.patch("/:itemId", validate(body), async (req, res) => {
    const companyId = Number(req.params.companyId);
    try {
      const [r] = await pool.query(`UPDATE ${table} SET name = ? WHERE id = ? AND company_id = ?`, [req.valid.body.name, req.params.itemId, companyId]);
      if (!r.affectedRows) throw notFound(label[0].toUpperCase() + label.slice(1));
    } catch (err) {
      if (err.code === "ER_DUP_ENTRY") throw conflict(`“${req.valid.body.name}” already exists.`);
      throw err;
    }
    await audit(req, { action: "update", entityType, entityId: Number(req.params.itemId), companyId, summary: req.valid.body.name });
    res.json({ data: { id: Number(req.params.itemId), name: req.valid.body.name } });
  });

  router.delete("/:itemId", async (req, res) => {
    const companyId = Number(req.params.companyId);
    const [[row]] = await pool.query(`SELECT name FROM ${table} WHERE id = ? AND company_id = ?`, [req.params.itemId, companyId]);
    if (!row) throw notFound(label[0].toUpperCase() + label.slice(1));
    const [[{ n }]] = await pool.query(`SELECT COUNT(*) AS n FROM employees WHERE ${entityType}_id = ?`, [req.params.itemId]);
    if (n > 0) throw conflict(`${n} ${n === 1 ? "person is" : "people are"} still in “${row.name}”. Move them first.`);
    await pool.query(`DELETE FROM ${table} WHERE id = ?`, [req.params.itemId]);
    await audit(req, { action: "delete", entityType, entityId: Number(req.params.itemId), companyId, summary: row.name });
    res.status(204).end();
  });

  return router;
}

module.exports = {
  departments: lookupRouter("departments", "department", "department"),
  designations: lookupRouter("designations", "designation", "designation"),
};
