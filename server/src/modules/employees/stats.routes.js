const express = require("express");
const { pool } = require("../../db/pool");

const router = express.Router({ mergeParams: true });

// Numbers for the company home page. Each is a single indexed query.
router.get("/", async (req, res) => {
  const companyId = Number(req.params.companyId);

  const [[counts]] = await pool.query(
    `SELECT
       SUM(status IN ('active','on_notice')) AS headcount,
       SUM(status = 'on_notice') AS on_notice,
       SUM(status = 'candidate') AS candidates,
       SUM(status IN ('active','on_notice') AND joining_date >= DATE_FORMAT(CURRENT_DATE, '%Y-%m-01') AND joining_date <= CURRENT_DATE) AS joined_this_month
     FROM employees WHERE company_id = ?`,
    [companyId]
  );

  const [upcoming] = await pool.query(
    `SELECT e.id, e.full_name, e.expected_joining_date, g.name AS designation_name
     FROM employees e LEFT JOIN designations g ON g.id = e.designation_id
     WHERE e.company_id = ? AND e.status = 'candidate' AND e.expected_joining_date >= CURRENT_DATE
     ORDER BY e.expected_joining_date ASC LIMIT 5`,
    [companyId]
  );

  const [recent] = await pool.query(
    `SELECT e.id, e.full_name, e.employee_code, e.joining_date, g.name AS designation_name
     FROM employees e LEFT JOIN designations g ON g.id = e.designation_id
     WHERE e.company_id = ? AND e.status IN ('active','on_notice') AND e.joining_date IS NOT NULL
     ORDER BY e.joining_date DESC LIMIT 5`,
    [companyId]
  );

  const [byDepartment] = await pool.query(
    `SELECT COALESCE(d.name, 'No department') AS name, COUNT(*) AS count
     FROM employees e LEFT JOIN departments d ON d.id = e.department_id
     WHERE e.company_id = ? AND e.status IN ('active','on_notice')
     GROUP BY d.id, d.name ORDER BY count DESC LIMIT 8`,
    [companyId]
  );

  // Birthdays in the next 30 days (year-agnostic).
  const [birthdays] = await pool.query(
    `SELECT id, full_name, date_of_birth,
            DATEDIFF(DATE_ADD(date_of_birth, INTERVAL (YEAR(CURRENT_DATE) - YEAR(date_of_birth)) + (DATE_FORMAT(date_of_birth, '%m%d') < DATE_FORMAT(CURRENT_DATE, '%m%d')) YEAR), CURRENT_DATE) AS in_days
     FROM employees
     WHERE company_id = ? AND status IN ('active','on_notice') AND date_of_birth IS NOT NULL
     HAVING in_days BETWEEN 0 AND 30 ORDER BY in_days LIMIT 5`,
    [companyId]
  );

  const [[assets]] = await pool.query(
    `SELECT COUNT(*) AS assigned, COUNT(DISTINCT aa.employee_id) AS holders
     FROM asset_assignments aa WHERE aa.company_id = ? AND aa.returned_on IS NULL`,
    [companyId]
  );

  // Passports that have expired or expire within 60 days, for current staff.
  const [expiring] = await pool.query(
    `SELECT id, full_name, 'passport' AS document, passport_expiry AS expires_on FROM employees
     WHERE company_id = ? AND status IN ('active','on_notice') AND passport_expiry IS NOT NULL
       AND passport_expiry <= DATE_ADD(CURRENT_DATE, INTERVAL 60 DAY)
     ORDER BY passport_expiry ASC LIMIT 10`,
    [companyId]
  );

  const [leaving] = await pool.query(
    `SELECT x.id AS exit_id, e.id, e.full_name, x.last_working_day
     FROM employee_exits x JOIN employees e ON e.id = x.employee_id
     WHERE x.company_id = ? AND x.status = 'in_progress' ORDER BY x.last_working_day ASC LIMIT 5`,
    [companyId]
  );

  const n = (v) => Number(v ?? 0);
  res.json({
    data: {
      headcount: n(counts.headcount),
      on_notice: n(counts.on_notice),
      candidates: n(counts.candidates),
      joined_this_month: n(counts.joined_this_month),
      upcoming_joinings: upcoming,
      recent_joiners: recent,
      by_department: byDepartment,
      birthdays,
      assets: { assigned: n(assets.assigned), holders: n(assets.holders) },
      expiring_documents: expiring,
      leaving,
    },
  });
});

module.exports = router;
