import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { companyPath } from "@/lib/activeCompany";
import { STATUS, STATUSES, calendarOf, dayLabel, days as fmtDays, todayIso } from "@/lib/attendance";
import { Avatar } from "@/components/ui/Avatar";
import { MenuPopover } from "@/components/ui/MenuPopover";
import { dayKind, recount } from "./useAttendance";

const HOLIDAY = "bg-[#f3eefe] text-[#6d3fc0]";
const HATCH = "bg-[repeating-linear-gradient(135deg,var(--color-line)_0_2px,transparent_2px_6px)]";

function Cell({ emp, day, cal, locked, future, onOpen }) {
  const kind = dayKind(emp, day);
  const mark = emp.marks[day.date];
  const s = mark && STATUS[mark.status];
  const what = s ? s.label : kind === "holiday" ? `Holiday · ${day.holiday}` : kind === "off" ? "Weekly off" : kind === "out" ? "Not employed" : "Not marked";
  const label = `${emp.full_name}, ${dayLabel(day.date, cal)}: ${what}`;

  if (kind === "out") {
    return (
      <td className="border-b border-line p-[3px]">
        <div className={cn("mx-auto size-[1.875rem] rounded-md", HATCH)} title={label} />
      </td>
    );
  }
  return (
    <td className="border-b border-line p-[3px]">
      <button
        type="button"
        disabled={locked}
        onClick={(e) => onOpen(e.currentTarget, emp, day)}
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        className={cn(
          "mx-auto flex size-[1.875rem] items-center justify-center rounded-md text-[0.6875rem] font-bold transition-all enabled:cursor-pointer enabled:hover:ring-2 enabled:hover:ring-accent/40",
          s
            ? s.cell
            : kind === "holiday"
              ? HOLIDAY
              : kind === "off"
                ? "bg-paper text-faint/70"
                : future
                  ? "text-transparent"
                  : "bg-warn-soft/60 text-warn/60"
        )}
      >
        {s ? s.code : kind === "holiday" ? "H" : kind === "off" ? "–" : future ? "" : "?"}
      </button>
    </td>
  );
}

const AHEAD_BLOCKED = ["present", "absent", "half_day"];

export function MonthView({ company, data, save, locked, onOpenDay }) {
  const [q, setQ] = useState("");
  const [menu, setMenu] = useState(null); // { anchor, emp, day }
  const today = todayIso();
  const cal = calendarOf(company); // Nepali months number their days 1–32 from 1 Baisakh etc.

  const employees = useMemo(() => {
    const f = q.trim().toLowerCase();
    return data.employees
      .filter((e) => !f || `${e.full_name} ${e.employee_code ?? ""}`.toLowerCase().includes(f))
      .map((e) => ({ ...e, summary: recount(e, data.days) }));
  }, [data, q]);

  const choose = (status) => {
    const { emp, day } = menu;
    setMenu(null);
    if ((emp.marks[day.date]?.status ?? null) !== status) save.mutate([{ employee_id: emp.id, date: day.date, status }]);
  };
  const current = menu ? (menu.emp.marks[menu.day.date]?.status ?? null) : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[0.78125rem] text-muted">
          {STATUSES.map((s) => (
            <span key={s.value} className="inline-flex items-center gap-1.5">
              <span className={cn("flex h-5 min-w-5 items-center justify-center rounded px-1 text-[0.625rem] font-bold", s.cell)}>{s.code}</span>
              {s.label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className={cn("flex size-5 items-center justify-center rounded text-[0.625rem] font-bold", HOLIDAY)}>H</span>Holiday
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="flex size-5 items-center justify-center rounded bg-warn-soft/60 text-[0.625rem] font-bold text-warn/60">?</span>Not marked
          </span>
        </div>
        <div className="relative sm:w-56">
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

      <div className="scroll-thin relative overflow-x-auto rounded-2xl border border-line bg-surface shadow-card">
        <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-20 h-14 min-w-40 border-b border-line bg-paper px-4 text-left text-[0.6875rem] font-semibold tracking-wider text-faint uppercase sm:min-w-56">
                Employee
              </th>
              {data.days.map((d) => {
                const isToday = d.date === today;
                return (
                  <th key={d.date} scope="col" className="h-14 border-b border-line bg-paper px-0 text-center">
                    <button
                      type="button"
                      onClick={() => onOpenDay(d.date)}
                      title={`Open ${dayLabel(d.date, cal)}${d.holiday ? ` · ${d.holiday}` : ""}`}
                      className={cn("mx-auto flex w-[1.875rem] cursor-pointer flex-col items-center rounded-md py-1 leading-tight transition-colors hover:bg-accent-soft", isToday && "bg-accent text-white hover:bg-accent-hover")}
                    >
                      <span className={cn("text-[0.625rem] font-semibold", isToday ? "text-white/80" : d.holiday ? "text-[#6d3fc0]" : "text-faint")}>{d.dow.slice(0, 1) + d.dow.slice(1, 2).toLowerCase()}</span>
                      <span className={cn("text-[0.8125rem] font-bold tabular-nums", isToday ? "text-white" : "text-ink")}>{d.bs_day ?? Number(d.date.slice(8))}</span>
                    </button>
                  </th>
                );
              })}
              <th scope="col" title="Present days" className="h-14 border-b border-l border-line bg-paper px-3 text-center text-[0.6875rem] font-semibold tracking-wider whitespace-nowrap text-faint uppercase">
                Present
              </th>
              <th scope="col" title="Absent + unpaid leave + half of half days" className="h-14 border-b border-line bg-paper px-3 text-center text-[0.6875rem] font-semibold tracking-wider whitespace-nowrap text-faint uppercase">
                Unpaid
              </th>
            </tr>
          </thead>
          <tbody>
            {employees.map((emp) => {
              const s = emp.summary;
              const unpaid = s.absent + s.unpaid_leave + s.half_day * 0.5;
              return (
                <tr key={emp.id} className="group">
                  <th scope="row" className="sticky left-0 z-10 border-b border-line bg-surface px-4 py-1.5 text-left font-normal group-hover:bg-paper">
                    <Link to={companyPath(company.id, `employees/${emp.id}`)} className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={emp.full_name} size="sm" />
                      <span className="min-w-0">
                        <span className="block max-w-28 truncate text-[0.8125rem] font-semibold text-ink hover:text-accent sm:max-w-40">{emp.full_name}</span>
                        <span className="block max-w-28 truncate text-[0.71875rem] text-faint sm:max-w-40">{emp.employee_code || emp.designation || "—"}</span>
                      </span>
                    </Link>
                  </th>
                  {data.days.map((d) => (
                    <Cell key={d.date} emp={emp} day={d} cal={cal} locked={locked} future={d.date > today} onOpen={(anchor, e, day) => setMenu({ anchor, emp: e, day })} />
                  ))}
                  <td className="border-b border-l border-line px-3 text-center font-semibold tabular-nums text-ok">{fmtDays(s.present)}</td>
                  <td className={cn("border-b border-line px-3 text-center tabular-nums", unpaid ? "font-semibold text-danger" : "text-faint")}>{fmtDays(unpaid)}</td>
                </tr>
              );
            })}
            {!employees.length && (
              <tr>
                <td colSpan={data.days.length + 3} className="px-5 py-8 text-center text-sm text-muted">
                  Nobody matches “{q}”.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <MenuPopover anchor={menu?.anchor} onClose={() => setMenu(null)} label="Set attendance" width={220}>
        {menu && (
          <>
            <p className="truncate px-2.5 pt-1.5 pb-2 text-[0.75rem] text-muted">
              <span className="font-semibold text-ink">{menu.emp.full_name}</span> · {dayLabel(menu.day.date, cal)}
            </p>
            {STATUSES.map((s) => (
              <button
                key={s.value}
                type="button"
                role="menuitemradio"
                aria-checked={current === s.value}
                // Present, absent and half day only once the day has come; leave can be planned ahead.
                disabled={menu.day.date > today && AHEAD_BLOCKED.includes(s.value) && current !== s.value}
                title={menu.day.date > today && AHEAD_BLOCKED.includes(s.value) ? "This day hasn't happened yet" : undefined}
                onClick={() => choose(s.value)}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[0.84375rem] font-medium hover:bg-paper focus:bg-paper focus:outline-none disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent",
                  current === s.value && "bg-paper"
                )}
              >
                <span className={cn("flex h-5 min-w-6 items-center justify-center rounded px-1 text-[0.625rem] font-bold", s.cell)}>{s.code}</span>
                <span className="flex-1">{s.label}</span>
                {current === s.value && <span className="text-[0.6875rem] font-semibold text-accent">Current</span>}
              </button>
            ))}
            <div className="mt-1 flex items-center justify-between border-t border-line px-1 pt-1.5">
              <button type="button" onClick={() => choose(null)} disabled={!current} className="cursor-pointer rounded-md px-1.5 py-1 text-[0.8125rem] text-muted hover:bg-paper hover:text-ink disabled:cursor-default disabled:opacity-40">
                Clear
              </button>
              <button type="button" onClick={() => (setMenu(null), onOpenDay(menu.day.date))} className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-[0.8125rem] font-semibold text-accent hover:bg-accent-soft">
                Whole day <ArrowRight className="size-3.5" aria-hidden />
              </button>
            </div>
          </>
        )}
      </MenuPopover>
    </div>
  );
}
