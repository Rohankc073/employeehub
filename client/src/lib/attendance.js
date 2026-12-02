import { useSearchParams } from "react-router-dom";
import { MONTHS as BS_MONTHS, FIRST_YEAR, LAST_YEAR, formatBs, monthKeyOf, toAd } from "@/lib/nepaliCalendar";
import { officeOf } from "@/lib/offices";

/** Attendance statuses HR can mark, with the short code shown in the grid. */
export const STATUSES = [
  { value: "present", code: "P", label: "Present", cell: "bg-ok-soft text-ok ring-ok/20", dot: "bg-ok" },
  { value: "absent", code: "A", label: "Absent", cell: "bg-danger-soft text-danger ring-danger/20", dot: "bg-danger" },
  { value: "half_day", code: "½", label: "Half day", cell: "bg-warn-soft text-warn ring-warn/20", dot: "bg-warn" },
  { value: "paid_leave", code: "PL", label: "Paid leave", cell: "bg-info-soft text-info ring-info/20", dot: "bg-info" },
  { value: "sick_leave", code: "SL", label: "Sick leave", cell: "bg-[#f3eefe] text-[#6d3fc0] ring-[#6d3fc0]/20", dot: "bg-[#6d3fc0]" },
  { value: "unpaid_leave", code: "UL", label: "Unpaid leave", cell: "bg-[#fdf0e8] text-[#b4501a] ring-[#b4501a]/20", dot: "bg-[#b4501a]" },
];
export const STATUS = Object.fromEntries(STATUSES.map((s) => [s.value, s]));
export const LEAVE_TYPES = ["paid_leave", "sick_leave", "unpaid_leave"];

/** Shift a YYYY-MM-DD date by n days. */
export function shiftDate(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const weekday = (date, style) => new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { weekday: style, timeZone: "UTC" });

/** "Tuesday, 1 December 2026"; for Nepali months "Tuesday, 15 Mangsir 2083". */
export const longDate = (date, cal = "ad") =>
  cal === "bs"
    ? `${weekday(date, "long")}, ${formatBs(date)}`
    : new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** "1 December 2026" */
export const adDate = (date, month = "long") => new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { day: "numeric", month, year: "numeric", timeZone: "UTC" });

const pad = (n) => String(n).padStart(2, "0");
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
// Months follow the office's calendar: ordinary months ("2026-11") or, for Nepal offices,
// Nepali (Bikram Sambat) months ("2083-08" is Mangsir 2083). Each helper takes the calendar,
// "ad" or "bs", last; calendarOf(company) says which.

/** "ad" (ordinary months) or "bs" (Nepali months) for a company. */
export const calendarOf = (company) => officeOf(company).calendar;

/** The month key a date falls in. */
export function monthOfDate(date, cal = "ad") {
  if (cal !== "bs") return date.slice(0, 7);
  return monthKeyOf(date) ?? (date < toAd(FIRST_YEAR, 1, 1) ? `${FIRST_YEAR}-01` : `${LAST_YEAR}-12`);
}

export const currentMonth = (cal = "ad") => monthOfDate(todayIso(), cal);

export function shiftMonth(month, by, cal = "ad") {
  const [y, m] = month.split("-").map(Number);
  if (cal === "bs") {
    const n = Math.min(Math.max(y * 12 + (m - 1) + by, FIRST_YEAR * 12), LAST_YEAR * 12 + 11);
    return `${Math.floor(n / 12)}-${pad((n % 12) + 1)}`;
  }
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

/** "November 2026" or "Mangsir 2083". */
export function monthLabel(month, cal = "ad") {
  if (cal === "bs") {
    const [y, m] = month.split("-").map(Number);
    return `${BS_MONTHS[m - 1]} ${y}`;
  }
  return new Date(`${month}-01T00:00:00Z`).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** The first (ordinary) date of a month. */
export function monthStart(month, cal = "ad") {
  if (cal !== "bs") return `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  return toAd(y, m, 1);
}

/** "Tue, 1 Dec"; for Nepali months "Tue, 15 Mangsir (1 Dec)". */
export const dayLabel = (date, cal = "ad") =>
  cal === "bs"
    ? `${weekday(date, "short")}, ${formatBs(date, false)} (${new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })})`
    : new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** The month in the URL (?month=2026-11), shared by Attendance and Payroll. */
export function useMonthParam(cal = "ad") {
  const [params, setParams] = useSearchParams();
  const raw = params.get("month");
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(raw || "") ? raw : currentMonth(cal);
  const setMonth = (m) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (m === currentMonth(cal)) next.delete("month");
        else next.set("month", m);
        return next;
      },
      { replace: true }
    );
  return [month, setMonth];
}

// Indian and Nepali rupees use lakh grouping (1,20,000.00); AED and USD the usual 120,000.00.
const indian = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const amountFmts = {
  INR: indian,
  NPR: indian,
  default: new Intl.NumberFormat("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
};
/** 120000 → "120,000.00" (or "1,20,000.00" for INR), without the currency code. */
export const amount = (v, currency) => (amountFmts[currency] ?? amountFmts.default).format(Number(v) || 0);
/** 120000, "AED" → "AED 120,000.00". */
export const money = (v, currency) => `${currency ? `${currency} ` : ""}${amount(v, currency)}`;

/** 1, 1.5, 2 → "1", "1.5", "2" */
export const days = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
