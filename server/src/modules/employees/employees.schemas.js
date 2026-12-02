const { z } = require("zod");

const DAYS = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
const SALARY_CURRENCIES = ["AED", "INR", "USD", "NPR"];

// Empty strings from forms become null; everything is trimmed.
const text = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const date = z
  .union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.")])
  .nullish()
  .transform((v) => v || null)
  .refine((v) => v === null || !Number.isNaN(Date.parse(v)), "Use a valid date.");

const email = z
  .union([z.literal(""), z.string().trim().toLowerCase().email("Enter a valid email address.").max(190)])
  .nullish()
  .transform((v) => v || null);

const phone = z
  .union([z.literal(""), z.string().trim().regex(/^[+\d][\d\s-]{6,19}$/, "Enter a valid phone number.")])
  .nullish()
  .transform((v) => v || null);

const id = z
  .union([z.literal(""), z.coerce.number().int().positive()])
  .nullish()
  .transform((v) => (v ? Number(v) : null));

function enumOrNull(values) {
  return z
    .union([z.literal(""), z.enum(values)])
    .nullish()
    .transform((v) => v || null);
}

const employeeFields = {
  first_name: z.string().trim().min(1, "Enter the first name.").max(80),
  middle_name: text(80),
  last_name: text(80),
  gender: enumOrNull(["male", "female", "other"]),
  date_of_birth: date,
  marital_status: enumOrNull(["single", "married", "divorced", "widowed"]),
  nationality: z
    .union([z.literal(""), z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Pick a country.")])
    .nullish()
    .transform((v) => v || null),

  work_email: email,
  personal_email: email,
  phone,
  alt_phone: phone,
  current_address: text(500),
  permanent_address: text(500),

  emergency_name: text(120),
  emergency_relation: text(60),
  emergency_phone: phone,

  // Home-country ID (Aadhaar, Nepali citizenship no., CNIC…). Encrypted at rest.
  // undefined = leave unchanged, "" or null = clear.
  national_id_number: z
    .union([
      z.literal(""),
      z.null(),
      z
        .string()
        .transform((v) => v.replace(/[\s-]/g, "").toUpperCase())
        .pipe(z.string().regex(/^[A-Z0-9]{4,30}$/, "Use letters and numbers only.")),
    ])
    .optional(),
  passport_number: z
    .union([z.literal(""), z.string().trim().toUpperCase().regex(/^[A-Z0-9]{5,20}$/, "Passport numbers are 5–20 letters or numbers.")])
    .nullish()
    .transform((v) => v || null),
  passport_expiry: date,

  department_id: id,
  designation_id: id,
  reporting_manager_id: id,
  employment_type: z.enum(["full_time", "part_time", "contract", "intern"]).optional(),
  work_location: text(120),
  expected_joining_date: date,
  joining_date: date,
  probation_end_date: date,
  monthly_salary: z
    .union([z.literal(""), z.null(), z.coerce.number().min(0, "Salary can't be negative.").max(99999999, "That amount is too large.")])
    .optional()
    .transform((v) => (v === "" ? null : v)),
  // Currency the monthly salary is paid in. "" = leave unchanged (new people default to AED).
  salary_currency: z
    .union([z.literal(""), z.enum(SALARY_CURRENCIES, { message: "Pick AED, INR, USD or NPR." })])
    .optional()
    .transform((v) => v || undefined),
  // null = follow the company's weekly off
  weekly_off_override: z.array(z.enum(DAYS)).max(6, "At least one working day is needed.").nullish(),
  employee_code: z
    .union([z.literal(""), z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{1,30}$/, "Use letters, numbers and dashes.")])
    .nullish()
    .transform((v) => v || null),
  notes: text(5000),
};

const createEmployeeSchema = z
  .object({
    ...employeeFields,
    status: z.enum(["candidate", "active"]).default("candidate"),
  })
  .refine((v) => v.status !== "active" || v.joining_date, { path: ["joining_date"], message: "Enter the joining date." });

const updateEmployeeSchema = z.object(employeeFields).partial();

const convertSchema = z.object({
  joining_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the joining date."),
  probation_end_date: date,
  employee_code: employeeFields.employee_code,
});

module.exports = { createEmployeeSchema, updateEmployeeSchema, convertSchema, DAYS, SALARY_CURRENCIES };
