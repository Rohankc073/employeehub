export const EXIT_TYPES = [
  { value: "resignation", label: "Resignation" },
  { value: "termination", label: "Termination" },
  { value: "end_of_contract", label: "End of contract" },
  { value: "absconding", label: "Absconding" },
  { value: "retirement", label: "Retirement" },
  { value: "death", label: "Death" },
  { value: "other", label: "Other" },
];

export const EXIT_STATUS = {
  in_progress: { label: "In progress", tone: "warn" },
  completed: { label: "Completed", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

/** Whole days from today until the date (negative when past). */
export function daysUntil(date) {
  const today = new Date(new Date().toISOString().slice(0, 10));
  return Math.round((new Date(date) - today) / 864e5);
}
