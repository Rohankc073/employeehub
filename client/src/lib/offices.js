// Countries a company's office can be in (keep in step with server/src/lib/offices.js).
// The office country decides the default salary currency, how phone numbers and addresses are labelled,
// and the calendar for attendance and payroll months ("bs": Nepali months).
export const OFFICES = [
  { code: "AE", name: "United Arab Emirates", short: "UAE", currency: "AED", calendar: "ad", phone: "+971 50 123 4567", state: "Emirate", postal: "PO Box", aliases: ["uae", "ae", "u.a.e", "emirates", "dubai", "abu dhabi", "sharjah"] },
  { code: "IN", name: "India", short: "India", currency: "INR", calendar: "ad", phone: "+91 98765 43210", state: "State", postal: "PIN code", aliases: ["in", "bharat"] },
  { code: "NP", name: "Nepal", short: "Nepal", currency: "NPR", calendar: "bs", phone: "+977 981 234 5678", state: "Province", postal: "Postal code", aliases: ["np"] },
  { code: "US", name: "United States", short: "US", currency: "USD", calendar: "ad", phone: "+1 212 555 0123", state: "State", postal: "ZIP code", aliases: ["us", "usa", "u.s.", "u.s.a.", "united states of america", "america"] },
];

export const OFFICE_OPTIONS = OFFICES.map((o) => ({ value: o.name, label: o.name }));

/** The office for a company (or a country name). Unknown or empty → UAE. */
export function officeOf(companyOrCountry) {
  const raw = typeof companyOrCountry === "string" ? companyOrCountry : companyOrCountry?.country;
  const c = String(raw || "").trim().toLowerCase();
  return OFFICES.find((o) => o.name.toLowerCase() === c || o.aliases.includes(c)) ?? OFFICES[0];
}
