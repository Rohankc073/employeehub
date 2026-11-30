// Nationalities common in the UAE workforce, with the name of each country's
// national ID so forms and document checklists use the right words.
export const COUNTRIES = [
  { code: "IN", name: "India", nationalId: "Aadhaar card" },
  { code: "NP", name: "Nepal", nationalId: "Citizenship certificate" },
  { code: "PK", name: "Pakistan", nationalId: "CNIC" },
  { code: "BD", name: "Bangladesh", nationalId: "National ID (NID)" },
  { code: "LK", name: "Sri Lanka", nationalId: "National ID (NIC)" },
  { code: "PH", name: "Philippines", nationalId: "PhilSys ID" },
  { code: "AE", name: "United Arab Emirates", nationalId: null },
  { code: "EG", name: "Egypt", nationalId: "National ID" },
  { code: "JO", name: "Jordan", nationalId: "National ID" },
  { code: "LB", name: "Lebanon", nationalId: "National ID" },
  { code: "SY", name: "Syria", nationalId: "National ID" },
  { code: "SD", name: "Sudan", nationalId: "National ID" },
  { code: "KE", name: "Kenya", nationalId: "National ID" },
  { code: "UG", name: "Uganda", nationalId: "National ID (NIN)" },
  { code: "NG", name: "Nigeria", nationalId: "NIN" },
  { code: "GH", name: "Ghana", nationalId: "Ghana Card" },
  { code: "ET", name: "Ethiopia", nationalId: "Fayda ID" },
  { code: "ID", name: "Indonesia", nationalId: "KTP" },
  { code: "CN", name: "China", nationalId: "Resident ID" },
  { code: "GB", name: "United Kingdom", nationalId: null },
  { code: "US", name: "United States", nationalId: null },
  { code: "ZZ", name: "Other", nationalId: "National ID" },
];

export const countryOf = (code) => COUNTRIES.find((c) => c.code === code) ?? null;
export const countryName = (code) => countryOf(code)?.name ?? null;

/** Label for the home-country ID, e.g. "Aadhaar card" for India. Null when there isn't a common one. */
export const nationalIdLabel = (code) => (code ? (countryOf(code)?.nationalId ?? "National ID") : "National ID");

export const COUNTRY_OPTIONS = COUNTRIES.map((c) => ({ value: c.code, label: c.name }));

/** Flag emoji from an ISO country code ("IN" -> 🇮🇳). */
export const flagOf = (code) => (code && code !== "ZZ" ? String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0))) : "");
