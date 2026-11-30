// Assets held (now and before) by one employee: GET /companies/:companyId/employees/:employeeId/assets
const express = require("express");
const { pool } = require("../../db/pool");
const { findEmployee } = require("../employees/employees.service");

const router = express.Router({ mergeParams: true });

router.get("/", async (req, res) => {
  const companyId = Number(req.params.companyId);
  const employee = await findEmployee(companyId, req.params.employeeId);
  const [rows] = await pool.query(
    `SELECT aa.id AS assignment_id, aa.assigned_on, aa.condition_out, aa.assign_notes, aa.returned_on, aa.condition_in, aa.return_notes,
            a.id AS asset_id, a.asset_tag, a.type, a.brand, a.model, a.serial_number, a.imei, a.sim_number, a.id_card_number, a.status
     FROM asset_assignments aa JOIN assets a ON a.id = aa.asset_id
     WHERE aa.employee_id = ? AND aa.company_id = ?
     ORDER BY aa.returned_on IS NOT NULL, aa.assigned_on DESC, aa.id DESC LIMIT 500`,
    [employee.id, companyId]
  );
  res.json({ data: { current: rows.filter((r) => !r.returned_on), past: rows.filter((r) => r.returned_on) } });
});

module.exports = router;
