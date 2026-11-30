import { ChevronLeft, ChevronRight } from "lucide-react";
import { currentMonth, monthLabel, shiftMonth } from "@/lib/attendance";

/** ‹ November 2026 › with a jump back to this month. */
export function MonthPicker({ month, onChange }) {
  const isNow = month === currentMonth();
  return (
    <div className="flex items-center gap-2">
      <div className="inline-flex h-10 items-center rounded-lg border border-line-strong bg-surface shadow-xs">
        <button
          type="button"
          onClick={() => onChange(shiftMonth(month, -1))}
          className="flex h-full w-9 cursor-pointer items-center justify-center rounded-l-lg text-muted hover:bg-paper hover:text-ink"
          aria-label="Previous month"
        >
          <ChevronLeft className="size-4" aria-hidden />
        </button>
        <span className="min-w-[8.5rem] px-1 text-center text-[13.5px] font-semibold tabular-nums" aria-live="polite">
          {monthLabel(month)}
        </span>
        <button
          type="button"
          onClick={() => onChange(shiftMonth(month, 1))}
          className="flex h-full w-9 cursor-pointer items-center justify-center rounded-r-lg text-muted hover:bg-paper hover:text-ink"
          aria-label="Next month"
        >
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>
      {!isNow && (
        <button type="button" onClick={() => onChange(currentMonth())} className="cursor-pointer text-[13px] font-medium text-accent hover:underline">
          This month
        </button>
      )}
    </div>
  );
}
