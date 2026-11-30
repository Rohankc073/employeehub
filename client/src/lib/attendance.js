import { useSearchParams } from "react-router-dom";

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

export const longDate = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const pad = (n) => String(n).padStart(2, "0");
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const currentMonth = () => todayIso().slice(0, 7);

export function shiftMonth(month, by) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

export const monthLabel = (month, style = "long") =>
  new Date(`${month}-01T00:00:00Z`).toLocaleString("en-GB", { month: style, year: "numeric", timeZone: "UTC" });

export const dayLabel = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** The month in the URL (?month=2026-11), shared by Attendance and Payroll. */
export function useMonthParam() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("month");
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(raw || "") ? raw : currentMonth();
  const setMonth = (m) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (m === currentMonth()) next.delete("month");
        else next.set("month", m);
        return next;
      },
      { replace: true }
    );
  return [month, setMonth];
}

const moneyFmt = new Intl.NumberFormat("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (v, currency) => `${currency ? `${currency} ` : ""}${moneyFmt.format(Number(v) || 0)}`;

/** 1, 1.5, 2 → "1", "1.5", "2" */
export const days = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
