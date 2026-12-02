import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarOff, CheckCheck, ChevronDown, ChevronLeft, ChevronRight, PartyPopper, Search } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/cn";
import { companyPath } from "@/lib/activeCompany";
import { LEAVE_TYPES, STATUS, adDate, calendarOf, longDate, shiftDate, todayIso } from "@/lib/attendance";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { MenuPopover } from "@/components/ui/MenuPopover";
import { Segmented } from "@/components/ui/ListControls";
import { dayKind } from "./useAttendance";

// In the two-column list: a line between the columns, and no bottom line under the last row of the left column.
const TWO_COL_ROW = "3xl:odd:border-r 3xl:[&:nth-last-child(2):nth-child(odd)]:border-b-0";

const MAIN = [
  { value: "present", label: "Present", on: "bg-ok text-white border-ok shadow-sm shadow-ok/25", hover: "hover:border-ok/50 hover:bg-ok-soft hover:text-ok" },
  { value: "absent", label: "Absent", on: "bg-danger text-white border-danger shadow-sm shadow-danger/25", hover: "hover:border-danger/50 hover:bg-danger-soft hover:text-danger" },
  { value: "half_day", label: "Half day", on: "bg-warn text-white border-warn shadow-sm shadow-warn/25", hover: "hover:border-warn/50 hover:bg-warn-soft hover:text-warn" },
];
const LEAVE_ON = "bg-info text-white border-info shadow-sm shadow-info/25";

function StatusButtons({ value, onChange, disabled, future, name }) {
  const [menu, setMenu] = useState(null);
  const isLeave = LEAVE_TYPES.includes(value);
  return (
    <div role="group" aria-label={`Attendance for ${name}`} className="grid w-full grid-cols-4 gap-1.5 sm:flex sm:w-auto">
      {MAIN.map((s) => (
        <button
          key={s.value}
          type="button"
          disabled={disabled || (future && value !== s.value)}
          title={future ? "This day hasn't happened yet. Only leave can be marked ahead." : undefined}
          aria-pressed={value === s.value}
          onClick={() => onChange(value === s.value ? null : s.value)}
          className={cn(
            "h-9 cursor-pointer rounded-lg border px-2 text-[0.8125rem] font-semibold transition-all active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:min-w-[5.5rem] sm:px-3",
            value === s.value ? s.on : cn("border-line-strong bg-surface text-muted", !disabled && s.hover)
          )}
        >
          {s.label}
        </button>
      ))}
      <button
        type="button"
        disabled={disabled}
        aria-pressed={isLeave}
        aria-haspopup="menu"
        onClick={(e) => setMenu(menu ? null : e.currentTarget)}
        className={cn(
          "inline-flex h-9 cursor-pointer items-center justify-center gap-1 rounded-lg border px-2 text-[0.8125rem] font-semibold transition-all active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:min-w-[7.5rem] sm:px-3",
          isLeave ? LEAVE_ON : "border-line-strong bg-surface text-muted hover:border-info/50 hover:bg-info-soft hover:text-info"
        )}
      >
        {/* Phones have room for a word: "Paid", "Sick", "Unpaid". */}
        <span className="truncate sm:hidden">{isLeave ? STATUS[value].label.replace(/ leave$/, "") : "Leave"}</span>
        <span className="hidden truncate sm:inline">{isLeave ? STATUS[value].label : "Leave"}</span>
        <ChevronDown className="hidden size-3.5 shrink-0 sm:block" aria-hidden />
      </button>
      <MenuPopover anchor={menu} onClose={() => setMenu(null)} label="Leave type" width={190}>
        {LEAVE_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            role="menuitemradio"
            aria-checked={value === t}
            onClick={() => (setMenu(null), onChange(t))}
            className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[0.84375rem] font-medium hover:bg-paper focus:bg-paper focus:outline-none"
          >
            <span className={cn("size-2 rounded-full", STATUS[t].dot)} />
            <span className="flex-1">{STATUS[t].label}</span>
            {t === "unpaid_leave" && <span className="text-[0.6875rem] text-faint">cuts pay</span>}
          </button>
        ))}
        {isLeave && (
          <button
            type="button"
            onClick={() => (setMenu(null), onChange(null))}
            className="mt-1 flex w-full cursor-pointer items-center rounded-lg border-t border-line px-2.5 pt-2.5 pb-2 text-left text-[0.8125rem] text-muted hover:bg-paper"
          >
            Clear
          </button>
        )}
      </MenuPopover>
    </div>
  );
}

function Count({ dot, label, value }) {
  return (
    <span className="inline-flex items-center gap-2 text-[0.8125rem] text-muted">
      <span className={cn("size-2 rounded-full", dot)} />
      <span className="font-bold text-ink tabular-nums">{value}</span> {label}
    </span>
  );
}

export function DayView({ company, data, date, onDate, save, locked }) {
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [showOff, setShowOff] = useState(false);
  const today = todayIso();
  const day = data.days.find((d) => d.date === date);
  const future = date > today; // only leave can be planned ahead

  const { working, off } = useMemo(() => {
    const working = [];
    const off = [];
    for (const e of data.employees) {
      const kind = dayKind(e, day);
      if (kind === "out") continue;
      (kind === "work" || e.marks[date] ? working : off).push({ ...e, kind });
    }
    return { working, off };
  }, [data, day, date]);

  const counts = useMemo(() => {
    const c = { present: 0, absent: 0, half_day: 0, leave: 0, none: 0 };
    for (const e of working) {
      const s = e.marks[date]?.status;
      if (!s) c.none++;
      else if (LEAVE_TYPES.includes(s)) c.leave++;
      else c[s]++;
    }
    return c;
  }, [working, date]);

  const f = q.trim().toLowerCase();
  const shown = working.filter((e) => (filter === "all" || !e.marks[date]) && (!f || `${e.full_name} ${e.employee_code ?? ""}`.toLowerCase().includes(f)));
  const marked = working.length - counts.none;
  const pct = working.length ? Math.round((marked / working.length) * 100) : 100;

  const set = (emp, status) => save.mutate([{ employee_id: emp.id, date, status }]);

  const markRest = () => {
    const entries = working.filter((e) => !e.marks[date]).map((e) => ({ employee_id: e.id, date, status: "present" }));
    if (!entries.length) return;
    save.mutate(entries, {
      onSuccess: () =>
        toast.success(`${entries.length} marked present`, {
          action: { label: "Undo", onClick: () => save.mutate(entries.map((e) => ({ ...e, status: null }))) },
        }),
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        <div className="flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="inline-flex h-10 items-center rounded-lg border border-line-strong bg-surface shadow-xs">
              <button type="button" onClick={() => onDate(shiftDate(date, -1))} className="flex h-full w-10 cursor-pointer items-center justify-center rounded-l-lg text-muted hover:bg-paper hover:text-ink" aria-label="Previous day">
                <ChevronLeft className="size-4" aria-hidden />
              </button>
              <input
                type="date"
                value={date}
                onChange={(e) => e.target.value && onDate(e.target.value)}
                aria-label="Pick a date"
                className="h-full w-[8.75rem] cursor-pointer border-x border-line bg-transparent px-2 text-center text-[0.84375rem] font-semibold outline-none"
              />
              <button type="button" onClick={() => onDate(shiftDate(date, 1))} className="flex h-full w-10 cursor-pointer items-center justify-center rounded-r-lg text-muted hover:bg-paper hover:text-ink" aria-label="Next day">
                <ChevronRight className="size-4" aria-hidden />
              </button>
            </div>
            <div className="min-w-0">
              <p className="truncate text-[0.9375rem] font-bold">
                {date === today ? "Today" : date === shiftDate(today, -1) ? "Yesterday" : longDate(date).split(",")[0]}
                {day?.holiday && <span className="ml-2 rounded-full bg-[#f3eefe] px-2 py-0.5 text-[0.6875rem] font-semibold text-[#6d3fc0]">{day.holiday}</span>}
              </p>
              <p className="truncate text-[0.8125rem] text-muted">
                {calendarOf(company) === "bs" ? (
                  <>
                    <span className="font-semibold text-ink">{longDate(date, "bs").split(", ")[1]}</span> · {adDate(date)}
                  </>
                ) : (
                  longDate(date)
                )}
              </p>
            </div>
            {date !== today && (
              <button type="button" onClick={() => onDate(today)} className="ml-1 cursor-pointer text-[0.8125rem] font-semibold text-accent hover:underline">
                Today
              </button>
            )}
          </div>
          {!locked && !future && counts.none > 0 && (
            <Button onClick={markRest} loading={save.isPending && save.variables?.length > 1}>
              <CheckCheck className="size-4" aria-hidden />
              Mark {counts.none === working.length ? "everyone" : `remaining ${counts.none}`} present
            </Button>
          )}
          {future && <p className="max-w-sm text-[0.8125rem] text-muted lg:text-right">This day hasn't come yet. You can mark planned leave now, and who came in on the day.</p>}
        </div>

        {working.length > 0 && (
          <div className="border-t border-line bg-paper/50 px-4 py-3.5 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
              <p className="text-[0.8125rem] font-semibold">
                {counts.none === 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-ok">
                    <PartyPopper className="size-4" aria-hidden /> All {working.length} marked
                  </span>
                ) : (
                  <>
                    {marked} of {working.length} marked
                  </>
                )}
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <Count dot="bg-ok" label="present" value={counts.present} />
                <Count dot="bg-danger" label="absent" value={counts.absent} />
                <Count dot="bg-warn" label="half day" value={counts.half_day} />
                <Count dot="bg-info" label="on leave" value={counts.leave} />
                {counts.none > 0 && <Count dot="bg-line-strong" label="not marked" value={counts.none} />}
              </div>
            </div>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
              <div className={cn("h-full rounded-full transition-all duration-500", pct === 100 ? "bg-ok" : "bg-accent")} style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}
      </section>

      {working.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line-strong bg-surface px-6 py-14 text-center">
          <span className="mb-1 flex size-12 items-center justify-center rounded-full bg-paper text-muted">
            <CalendarOff className="size-5" aria-hidden />
          </span>
          <p className="font-semibold">{day?.holiday ? `${day.holiday} — a holiday` : "Nobody works on this day"}</p>
          <p className="max-w-sm text-sm text-muted">{off.length ? "Everyone is on their weekly off or a holiday." : "No employees were on the payroll on this date."}</p>
        </div>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          <div className="flex flex-col gap-3 border-b border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <Segmented
              label="Show"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: `Everyone · ${working.length}` },
                { value: "todo", label: `Not marked · ${counts.none}` },
              ]}
            />
            <div className="relative sm:w-60">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Find a person"
                aria-label="Find a person"
                className="h-10 w-full rounded-lg border border-line-strong bg-surface pr-3 pl-9 text-sm outline-none placeholder:text-faint focus:border-accent focus:ring-3 focus:ring-accent/15"
              />
            </div>
          </div>
          {/* Big screens: two columns of people, so there's less scrolling and no wide empty gap per row. */}
          <ul className="3xl:grid 3xl:grid-cols-2">
            {shown.map((e) => {
              const status = e.marks[date]?.status ?? null;
              return (
                <li key={e.id} className={cn("flex flex-col gap-3 border-b border-line px-4 py-3 transition-colors last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:px-5", TWO_COL_ROW, !status && !locked && "bg-warn-soft/25")}>
                  <Link to={companyPath(company.id, `employees/${e.id}`)} className="flex min-w-0 items-center gap-3">
                    <Avatar name={e.full_name} />
                    <span className="min-w-0">
                      <span className="block truncate text-[0.875rem] font-semibold text-ink hover:text-accent">{e.full_name}</span>
                      <span className="block truncate text-[0.78125rem] text-faint">
                        {[e.employee_code, e.designation].filter(Boolean).join(" · ") || "—"}
                        {e.kind !== "work" && <span className="ml-1.5 text-[#6d3fc0]">· {e.kind === "holiday" ? "holiday" : "weekly off"}</span>}
                        {LEAVE_TYPES.includes(status) && e.marks[date]?.note && <span className="ml-1.5 text-info">· {e.marks[date].note}</span>}
                      </span>
                    </span>
                  </Link>
                  <StatusButtons value={status} onChange={(s) => set(e, s)} disabled={locked} future={future} name={e.full_name} />
                </li>
              );
            })}
            {!shown.length && (
              <li className="px-5 py-10 text-center text-sm text-muted 3xl:col-span-2">
                {filter === "todo" && !f ? (
                  <span className="inline-flex items-center gap-2 font-medium text-ok">
                    <PartyPopper className="size-4" aria-hidden /> Everyone is marked for this day.
                  </span>
                ) : (
                  `Nobody matches “${q}”.`
                )}
              </li>
            )}
          </ul>
        </section>
      )}

      {off.length > 0 && (
        <section className="rounded-2xl border border-line bg-surface shadow-card">
          <button type="button" onClick={() => setShowOff((v) => !v)} aria-expanded={showOff} className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left sm:px-5">
            <span className="text-[0.84375rem] font-semibold">
              Off this day <span className="font-normal text-muted">· {off.length} {off.length === 1 ? "person" : "people"} on weekly off or holiday</span>
            </span>
            <ChevronDown className={cn("size-4 text-muted transition-transform", showOff && "rotate-180")} aria-hidden />
          </button>
          {showOff && (
            <ul className="border-t border-line 3xl:grid 3xl:grid-cols-2">
              {off.map((e) => (
                <li key={e.id} className={cn("flex flex-col gap-3 border-b border-line px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:px-5", TWO_COL_ROW)}>
                  <span className="flex min-w-0 items-center gap-3">
                    <Avatar name={e.full_name} />
                    <span className="min-w-0">
                      <span className="block truncate text-[0.875rem] font-semibold">{e.full_name}</span>
                      <span className="block truncate text-[0.78125rem] text-faint">{e.kind === "holiday" ? "Holiday" : "Weekly off"} · mark only if they worked</span>
                    </span>
                  </span>
                  <StatusButtons value={e.marks[date]?.status ?? null} onChange={(s) => set(e, s)} disabled={locked} future={future} name={e.full_name} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
