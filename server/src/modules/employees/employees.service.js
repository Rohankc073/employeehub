const { pool } = require("../../db/pool");
const { encrypt } = require("../../lib/crypto");
const { badRequest, conflict, notFound } = require("../../lib/errors");

const SELECT = `
  SELECT e.*, d.name AS department_name, g.name AS designation_name,
         m.full_name AS manager_name, m.employee_code AS manager_code,
         c.weekly_off_days AS company_weekly_off
  FROM employees e
  JOIN companies c ON c.id = e.company_id
  LEFT JOIN departments d ON d.id = e.department_id
  LEFT JOIN designations g ON g.id = e.designation_id
  LEFT JOIN employees m ON m.id = e.reporting_manager_id`;

const splitSet = (v) => (v ? v.split(",") : []);

/** Shapes a DB row for the API. Encrypted columns never leave the server. */
function serialize(row) {
  const { national_id_enc, company_weekly_off, weekly_off_override, ...rest } = row;
  return {
    ...rest,
    national_id_masked: row.national_id_last4 ? `•••• ${row.national_id_last4}` : null,
    has_national_id: Boolean(national_id_enc),
    weekly_off_override: weekly_off_override === null ? null : splitSet(weekly_off_override),
    weekly_off_days: weekly_off_override === null ? splitSet(company_weekly_off) : splitSet(weekly_off_override),
  };
}

async function findEmployee(companyId, employeeId, conn = pool) {
  const [rows] = await conn.query(`${SELECT} WHERE e.id = ? AND e.company_id = ?`, [employeeId, companyId]);
  if (!rows[0]) throw notFound("Employee");
  return rows[0];
}

/** Turns validated input into column values, encrypting sensitive numbers. */
function toColumns(input) {
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined || k === "status") continue;
    if (k === "national_id_number") {
      out.national_id_enc = v ? encrypt(v) : null;
      out.national_id_last4 = v ? v.slice(-4) : null;

    } else if (k === "weekly_off_override") {
      out.weekly_off_override = v === null ? null : v.join(",");
    } else {
      out[k] = v;
    }
  }
  return out;
}

/** Department, designation and manager must belong to the same company. */
async function checkReferences(companyId, cols, employeeId = null) {
  const checks = [
    ["department_id", "departments", "department"],
    ["designation_id", "designations", "designation"],
    ["reporting_manager_id", "employees", "reporting manager"],
  ];
  for (const [col, table, label] of checks) {
    if (!cols[col]) continue;
    if (col === "reporting_manager_id" && employeeId && cols[col] === Number(employeeId)) {
      throw badRequest("Someone can't report to themselves.", { fields: { reporting_manager_id: "Pick someone else." } });
    }
    const [[row]] = await pool.query(`SELECT id FROM ${table} WHERE id = ? AND company_id = ?`, [cols[col], companyId]);
    if (!row) throw badRequest(`That ${label} isn't in this company.`, { fields: { [col]: `Pick a ${label} from this company.` } });
  }
}

/**
 * Next free code like "SRL-0007". Locks the company row so two HRs adding
 * people at the same moment can't get the same number.
 */
async function nextEmployeeCode(conn, companyId) {
  const [[company]] = await conn.query("SELECT code, next_employee_seq FROM companies WHERE id = ? FOR UPDATE", [companyId]);
  let seq = company.next_employee_seq;
  for (;;) {
    const code = `${company.code}-${String(seq).padStart(4, "0")}`;
    const [[taken]] = await conn.query("SELECT id FROM employees WHERE company_id = ? AND employee_code = ?", [companyId, code]);
    seq += 1;
    if (!taken) {
      await conn.query("UPDATE companies SET next_employee_seq = ? WHERE id = ?", [seq, companyId]);
      return code;
    }
  }
}

async function ensureCodeFree(conn, companyId, code, exceptId = 0) {
  const [[row]] = await conn.query("SELECT id FROM employees WHERE company_id = ? AND employee_code = ? AND id <> ?", [companyId, code, exceptId]);
  if (row) throw conflict(`Employee ID ${code} is already in use.`);
}

module.exports = { SELECT, serialize, findEmployee, toColumns, checkReferences, nextEmployeeCode, ensureCodeFree };
