// Countries a company's office can be in. The office country decides local time (attendance
// reminders), the default salary currency, how phone numbers and addresses are labelled, and
// the calendar months for attendance and payroll ("bs": Nepali months, paid on the 1st of the next).
const OFFICES = [
  { code: "AE", name: "United Arab Emirates", short: "UAE", timeZone: "Asia/Dubai", currency: "AED", calendar: "ad", aliases: ["uae", "ae", "u.a.e", "emirates", "dubai", "abu dhabi", "sharjah"] },
  { code: "IN", name: "India", short: "India", timeZone: "Asia/Kolkata", currency: "INR", calendar: "ad", aliases: ["in", "bharat"] },
  { code: "NP", name: "Nepal", short: "Nepal", timeZone: "Asia/Kathmandu", currency: "NPR", calendar: "bs", aliases: ["np"] },
  { code: "US", name: "United States", short: "US", timeZone: "America/New_York", currency: "USD", calendar: "ad", aliases: ["us", "usa", "u.s.", "u.s.a.", "united states of america", "america"] },
];
const OFFICE_NAMES = OFFICES.map((o) => o.name);
const DEFAULT_OFFICE = OFFICES[0];

/** The office for a company's country text ("India", "UAE", "usa" ...). Unknown or empty → UAE. */
function officeOf(country) {
  const c = String(country || "").trim().toLowerCase();
  if (!c) return DEFAULT_OFFICE;
  return OFFICES.find((o) => o.name.toLowerCase() === c || o.aliases.includes(c)) ?? DEFAULT_OFFICE;
}

/** Today's date (YYYY-MM-DD) and hour (0–23) in a time zone. */
function localNow(timeZone, now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

module.exports = { OFFICES, OFFICE_NAMES, DEFAULT_OFFICE, officeOf, localNow };
