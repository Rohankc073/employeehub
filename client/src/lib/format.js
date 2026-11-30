const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

// Non-breaking spaces keep "2 Nov 2026" on one line in tight table cells.
export const formatDate = (v) => (v ? dateFmt.format(new Date(v)).replace(/ /g, "\u00a0") : "—");
export const formatDateTime = (v) => (v ? dateTimeFmt.format(new Date(v)).replace(/ /g, "\u00a0") : "Never");

export const DAYS = [
  { value: "MON", short: "Mon", label: "Monday" },
  { value: "TUE", short: "Tue", label: "Tuesday" },
  { value: "WED", short: "Wed", label: "Wednesday" },
  { value: "THU", short: "Thu", label: "Thursday" },
  { value: "FRI", short: "Fri", label: "Friday" },
  { value: "SAT", short: "Sat", label: "Saturday" },
  { value: "SUN", short: "Sun", label: "Sunday" },
];

export const formatDays = (days) =>
  days?.length ? DAYS.filter((d) => days.includes(d.value)).map((d) => d.short).join(", ") : "None";
