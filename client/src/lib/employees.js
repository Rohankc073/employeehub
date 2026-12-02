import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { countryOf, nationalIdLabel } from "@/lib/countries";
import { officeOf } from "@/lib/offices";

export const STATUS = {
  candidate: { label: "Candidate", tone: "info" },
  active: { label: "Active", tone: "ok" },
  on_notice: { label: "On notice", tone: "warn" },
  exited: { label: "Exited", tone: "neutral" },
  not_joined: { label: "Did not join", tone: "neutral" },
};

export const EMPLOYMENT_TYPES = [
  { value: "full_time", label: "Full time" },
  { value: "part_time", label: "Part time" },
  { value: "contract", label: "Contract" },
  { value: "intern", label: "Intern" },
];

export const GENDERS = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
  { value: "other", label: "Other" },
];

export const MARITAL = [
  { value: "single", label: "Single" },
  { value: "married", label: "Married" },
  { value: "divorced", label: "Divorced" },
  { value: "widowed", label: "Widowed" },
];

export const DOC_CATEGORIES = [
  { value: "passport", label: "Passport" },
  { value: "national_id", label: "National ID" },
  { value: "family_book", label: "Family book (Khulasat Al Qaid)" },
  { value: "photo", label: "Photo" },
  { value: "offer_letter", label: "Offer letter" },
  { value: "contract", label: "Employment contract" },
  { value: "education", label: "Education certificate" },
  { value: "experience", label: "Experience / relieving letter" },
  { value: "other", label: "Other" },
];

/** Category options with the national ID named for this person's country. */
export function docCategoriesFor(nationality) {
  const idLabel = nationalIdLabel(nationality);
  return DOC_CATEGORIES.filter((c) => (c.value === "family_book" ? nationality === "AE" : c.value === "national_id" ? nationality !== "AE" : true)).map((c) =>
    c.value === "national_id" ? { ...c, label: idLabel || "National ID" } : c
  );
}

/**
 * Documents HR should have on file: passport, home-country ID (if that country has one), photo, contract.
 * Someone working in their own country (an Indian at an India office) needs their national ID, not a passport.
 */
export function requiredDocuments(nationality, officeCode = "AE") {
  if (nationality === "AE") return ["passport", "family_book", "photo", "contract"];
  const hasId = Boolean(nationalIdLabel(nationality) && countryOf(nationality)?.nationalId !== null);
  if (nationality && nationality === officeCode) return [...(hasId ? ["national_id"] : []), "photo", "contract"];
  const list = ["passport"];
  if (nationalIdLabel(nationality) && countryOf(nationality)?.nationalId !== null) list.push("national_id");
  return [...list, "photo", "contract"];
}

/** "expired" | "soon" (within 60 days) | "ok" | null */
export function expiryState(date) {
  if (!date) return null;
  const days = Math.floor((new Date(date) - new Date(today())) / 864e5);
  return days < 0 ? "expired" : days <= 60 ? "soon" : "ok";
}

export const EXPIRING_DOCS = { passport: "Passport" };

export const labelOf = (list, value) => list.find((o) => o.value === value)?.label ?? "—";

export const SALARY_CURRENCIES = [
  { value: "AED", label: "AED · UAE dirham" },
  { value: "INR", label: "INR · Indian rupee" },
  { value: "USD", label: "USD · US dollar" },
  { value: "NPR", label: "NPR · Nepali rupee" },
];
/** New people default to the currency of the company's office country. */
export const defaultCurrency = (company) => officeOf(company).currency;

const INDIAN_GROUPING = new Set(["INR", "NPR"]); // 1,20,000 rather than 120,000
const moneyFmts = {};
const moneyFmt = (currency) =>
  (moneyFmts[currency] ??= new Intl.NumberFormat(INDIAN_GROUPING.has(currency) ? "en-IN" : "en-AE", { style: "currency", currency, currencyDisplay: "code", maximumFractionDigits: 2, minimumFractionDigits: 0 }));
/** 8500 → "AED 8,500"; 120000, "INR" → "INR 1,20,000". */
export const formatMoney = (v, currency = "AED") => (v == null || v === "" ? "—" : moneyFmt(currency || "AED").format(Number(v)).replace(/\u00a0/g, " "));

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const today = () => new Date().toISOString().slice(0, 10);

/** Departments and designations for one company (small lists, cached). */
export function useLookups(companyId) {
  const departments = useQuery({
    queryKey: ["departments", companyId],
    queryFn: () => api.get(`/companies/${companyId}/departments`),
    enabled: Boolean(companyId),
    staleTime: 5 * 60_000,
  });
  const designations = useQuery({
    queryKey: ["designations", companyId],
    queryFn: () => api.get(`/companies/${companyId}/designations`),
    enabled: Boolean(companyId),
    staleTime: 5 * 60_000,
  });
  const toOptions = (q) => (q.data?.data ?? []).map((d) => ({ value: d.id, label: d.name }));
  return { departments: toOptions(departments), designations: toOptions(designations) };
}
