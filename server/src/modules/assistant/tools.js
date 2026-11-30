// The only things the AI assistant can do: read-only searches, always limited to the
// companies the signed-in user may see. The AI never writes SQL; it picks a tool and
// arguments, which are validated here before any query runs.
const { z } = require("zod");
const { pool } = require("../../db/pool");
const { likeTerm } = require("../../lib/pagination");

const STATUS_GROUPS = {
  current: ["active", "on_notice"],
  candidates: ["candidate"],
  former: ["exited", "not_joined"],
  all: ["candidate", "active", "on_notice", "exited", "not_joined"],
};
const ASSET_TYPES = ["laptop", "phone", "sim", "id_card", "other"];
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Companies this user can search. Super admins: every active company. */
async function scopeFor(user) {
  if (user.role === "super_admin") {
    const [rows] = await pool.query("SELECT id, name, code FROM companies WHERE status = 'active'");
    return rows;
  }
  if (!user.companyIds?.length) return [];
  const [rows] = await pool.query("SELECT id, name, code FROM companies WHERE id IN (?) AND status = 'active'", [user.companyIds]);
  return rows;
}

function companyFilter(scope, code) {
  if (!code) return scope.map((c) => c.id);
  const c = scope.find((x) => x.code.toLowerCase() === String(code).toLowerCase() || x.name.toLowerCase().includes(String(code).toLowerCase()));
  return c ? [c.id] : [];
}

const PERSON_SELECT = `
  SELECT e.id, e.company_id, c.name AS company_name, c.code AS company_code, c.color AS company_color,
         e.employee_code, e.full_name, e.status, e.nationality, e.phone, e.work_email, e.personal_email,
         e.joining_date, e.expected_joining_date, e.last_working_day, e.monthly_salary, e.salary_currency,
         e.employment_type, e.work_location, d.name AS department, g.name AS designation, m.full_name AS manager,
         (SELECT COUNT(*) FROM asset_assignments aa WHERE aa.employee_id = e.id AND aa.returned_on IS NULL) AS assets_held
  FROM employees e
  JOIN companies c ON c.id = e.company_id
  LEFT JOIN departments d ON d.id = e.department_id
  LEFT JOIN designations g ON g.id = e.designation_id
  LEFT JOIN employees m ON m.id = e.reporting_manager_id`;

const findPeopleArgs = z.object({
  name: z.string().trim().max(80).optional(),
  status: z.enum(Object.keys(STATUS_GROUPS)).default("all"),
  company: z.string().trim().max(80).optional(),
  department: z.string().trim().max(80).optional(),
  designation: z.string().trim().max(80).optional(),
  nationality: z.string().trim().length(2).optional(),
  joined_from: date.optional(),
  joined_to: date.optional(),
  salary_min: z.coerce.number().optional(),
  salary_max: z.coerce.number().optional(),
  limit: z.coerce.number().int().min(1).max(25).default(10),
});

async function findPeople(scope, raw) {
  const a = findPeopleArgs.parse(raw ?? {});
  const companyIds = companyFilter(scope, a.company);
  if (!companyIds.length) return { total: 0, people: [] };
  const where = ["e.company_id IN (?)", "e.status IN (?)"];
  const params = [companyIds, STATUS_GROUPS[a.status]];
  if (a.name) {
    // Every word must match somewhere in the name, ID, phone or email.
    for (const word of a.name.split(/\s+/).filter(Boolean).slice(0, 4)) {
      const t = likeTerm(word);
      where.push("(e.full_name LIKE ? OR e.employee_code LIKE ? OR e.phone LIKE ? OR e.personal_email LIKE ? OR e.work_email LIKE ?)");
      params.push(t, t, t, t, t);
    }
  }
  if (a.department) (where.push("d.name LIKE ?"), params.push(likeTerm(a.department)));
  if (a.designation) (where.push("g.name LIKE ?"), params.push(likeTerm(a.designation)));
  if (a.nationality) (where.push("e.nationality = ?"), params.push(a.nationality.toUpperCase()));
  if (a.joined_from) (where.push("COALESCE(e.joining_date, e.expected_joining_date) >= ?"), params.push(a.joined_from));
  if (a.joined_to) (where.push("COALESCE(e.joining_date, e.expected_joining_date) <= ?"), params.push(a.joined_to));
  if (a.salary_min !== undefined) (where.push("e.monthly_salary >= ?"), params.push(a.salary_min));
  if (a.salary_max !== undefined) (where.push("e.monthly_salary <= ?"), params.push(a.salary_max));
  const whereSql = `WHERE ${where.join(" AND ")}`;

  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN designations g ON g.id = e.designation_id ${whereSql}`,
    params
  );
  const [people] = await pool.query(`${PERSON_SELECT} ${whereSql} ORDER BY e.full_name LIMIT ?`, [...params, a.limit]);
  return { total, people };
}

async function personDetails(scope, raw) {
  const { employee_id } = z.object({ employee_id: z.coerce.number().int().positive() }).parse(raw ?? {});
  const ids = scope.map((c) => c.id);
  if (!ids.length) return { found: false };
  const [[person]] = await pool.query(`${PERSON_SELECT} WHERE e.id = ? AND e.company_id IN (?)`, [employee_id, ids]);
  if (!person) return { found: false };
  const [assets] = await pool.query(
    `SELECT a.asset_tag, a.type, a.brand, a.model, a.serial_number, a.imei, a.sim_number, aa.assigned_on
     FROM asset_assignments aa JOIN assets a ON a.id = aa.asset_id WHERE aa.employee_id = ? AND aa.returned_on IS NULL`,
    [person.id]
  );
  const [docs] = await pool.query("SELECT category, COUNT(*) AS n FROM employee_documents WHERE employee_id = ? AND deleted_at IS NULL GROUP BY category", [person.id]);
  const [[exit]] = await pool.query("SELECT exit_type, last_working_day, status FROM employee_exits WHERE employee_id = ? ORDER BY id DESC LIMIT 1", [person.id]);
  return { found: true, person, assets, documents: docs, exit: exit ?? null };
}

const findAssetsArgs = z.object({
  query: z.string().trim().max(80).optional(),
  type: z.enum(ASSET_TYPES).optional(),
  status: z.enum(["assigned", "returned", "lost", "all"]).default("assigned"),
  company: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(25).default(10),
});

async function findAssets(scope, raw) {
  const a = findAssetsArgs.parse(raw ?? {});
  const companyIds = companyFilter(scope, a.company);
  if (!companyIds.length) return { total: 0, assets: [] };
  const where = ["a.company_id IN (?)"];
  const params = [companyIds];
  if (a.status !== "all") (where.push("a.status = ?"), params.push(a.status));
  if (a.type) (where.push("a.type = ?"), params.push(a.type));
  if (a.query) {
    for (const word of a.query.split(/\s+/).filter(Boolean).slice(0, 4)) {
      const t = likeTerm(word);
      where.push("(a.asset_tag LIKE ? OR a.brand LIKE ? OR a.model LIKE ? OR a.serial_number LIKE ? OR a.imei LIKE ? OR a.sim_number LIKE ? OR a.id_card_number LIKE ? OR e.full_name LIKE ?)");
      params.push(t, t, t, t, t, t, t, t);
    }
  }
  const whereSql = `WHERE ${where.join(" AND ")}`;
  const from = `FROM assets a JOIN companies c ON c.id = a.company_id
    LEFT JOIN asset_assignments aa ON aa.asset_id = a.id AND aa.returned_on IS NULL
    LEFT JOIN employees e ON e.id = aa.employee_id`;
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from} ${whereSql}`, params);
  const [assets] = await pool.query(
    `SELECT a.id, a.company_id, c.code AS company_code, a.asset_tag, a.type, a.brand, a.model, a.serial_number, a.imei, a.sim_number, a.sim_provider, a.id_card_number, a.status,
            e.id AS holder_id, e.full_name AS holder_name, aa.assigned_on
     ${from} ${whereSql} ORDER BY a.updated_at DESC LIMIT ?`,
    [...params, a.limit]
  );
  return { total, assets };
}

async function companyOverview(scope, raw) {
  const { company } = z.object({ company: z.string().trim().max(80).optional() }).parse(raw ?? {});
  const companyIds = companyFilter(scope, company);
  if (!companyIds.length) return { companies: [] };
  const [rows] = await pool.query(
    `SELECT c.id, c.name, c.code,
            SUM(e.status IN ('active','on_notice')) AS employees,
            SUM(e.status = 'candidate') AS candidates,
            SUM(e.status = 'on_notice') AS leaving,
            SUM(e.status IN ('active','on_notice') AND e.passport_expiry <= DATE_ADD(CURRENT_DATE, INTERVAL 60 DAY)) AS passports_expiring,
            ROUND(SUM(CASE WHEN e.status IN ('active','on_notice') THEN e.monthly_salary ELSE 0 END), 2) AS monthly_payroll_aed
     FROM companies c LEFT JOIN employees e ON e.company_id = c.id
     WHERE c.id IN (?) GROUP BY c.id, c.name, c.code ORDER BY c.name`,
    [companyIds]
  );
  return { companies: rows.map((r) => ({ ...r, employees: Number(r.employees ?? 0), candidates: Number(r.candidates ?? 0), leaving: Number(r.leaving ?? 0), passports_expiring: Number(r.passports_expiring ?? 0) })) };
}

/** Declarations sent to Gemini (OpenAPI-style parameter schemas). */
const DECLARATIONS = [
  {
    name: "find_people",
    description:
      "Search employees and candidates. Use for any question about people: by name, salary, department, designation, nationality (ISO 2-letter code, e.g. IN, NP, PK), joining dates, or status. Returns matching people with company, designation, salary (AED per month), joining date, contact details and how many assets they hold.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Part of a name, employee ID, phone or email, e.g. 'rohan'" },
        status: { type: "string", enum: Object.keys(STATUS_GROUPS), description: "current = working now; candidates = not joined yet; former = left; all (default)" },
        company: { type: "string", description: "Company code or name, only if the user names one" },
        department: { type: "string" },
        designation: { type: "string" },
        nationality: { type: "string", description: "ISO country code, e.g. IN for Indian" },
        joined_from: { type: "string", description: "YYYY-MM-DD" },
        joined_to: { type: "string", description: "YYYY-MM-DD" },
        salary_min: { type: "number" },
        salary_max: { type: "number" },
        limit: { type: "integer", description: "Max results, default 10" },
      },
    },
  },
  {
    name: "person_details",
    description: "Everything about one person found with find_people: assets they hold, documents on file, and exit status.",
    parameters: { type: "object", properties: { employee_id: { type: "integer" } }, required: ["employee_id"] },
  },
  {
    name: "find_assets",
    description: "Search assets given to employees (laptops, phones, SIMs, ID cards) by tag, make, model, serial, IMEI, SIM number or holder's name.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string" },
        type: { type: "string", enum: ASSET_TYPES },
        status: { type: "string", enum: ["assigned", "returned", "lost", "all"], description: "assigned (default) = with someone now" },
        company: { type: "string" },
        limit: { type: "integer" },
      },
    },
  },
  {
    name: "company_overview",
    description: "Headcount, candidates, people leaving, passports expiring soon and total monthly salary per company.",
    parameters: { type: "object", properties: { company: { type: "string" } } },
  },
];

const RUNNERS = { find_people: findPeople, person_details: personDetails, find_assets: findAssets, company_overview: companyOverview };

async function runTool(scope, name, args) {
  const run = RUNNERS[name];
  if (!run) return { error: `Unknown tool ${name}` };
  try {
    return await run(scope, args);
  } catch (err) {
    // Bad arguments from the model are reported back to it, not raised.
    if (Array.isArray(err?.issues)) return { error: "Invalid arguments", details: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
    throw err;
  }
}

module.exports = { scopeFor, runTool, findPeople, findAssets, DECLARATIONS };
