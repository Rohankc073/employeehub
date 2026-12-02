import { Link } from "react-router-dom";
import { CalendarDays, CalendarRange, CheckCircle2, PartyPopper, Wallet } from "lucide-react";
import { companyPath } from "@/lib/activeCompany";
import { STATUS, adDate, money, shiftDate } from "@/lib/attendance";
import { formatBs } from "@/lib/nepaliCalendar";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const between = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
/** A date in the office's calendar: "8 Dec 2026" or "22 Mangsir 2083". */
export const officeDate = (date, cal) => (cal === "bs" ? formatBs(date) : adDate(date, "short"));
const range = (from, to, cal) => (from === to ? officeDate(from, cal) : `${officeDate(from, cal)} – ${officeDate(to, cal)}`);
const inDays = (n) => (n === 0 ? "Today" : n === 1 ? "Tomorrow" : `In ${n} days`);

export function Panel({ title, icon: Icon, children, action, className }) {
  return (
    <section className={cn("flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card", className)}>
      <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <h2 className="flex min-w-0 items-center gap-2 truncate text-sm font-semibold">
          {Icon && <Icon className="size-4 shrink-0 text-muted" aria-hidden />}
          {title}
        </h2>
        {action && <div className="shrink-0 whitespace-nowrap">{action}</div>}
      </header>
      {children}
    </section>
  );
}

export function PanelLink({ to, children }) {
  return (
    <Link to={to} className="text-xs font-medium text-accent hover:underline">
      {children}
    </Link>
  );
}

const TODAY_PARTS = [
  { key: "present", label: "Present", bar: "bg-ok" },
  { key: "half_day", label: "Half day", bar: "bg-warn" },
  { key: "on_leave", label: "On leave", bar: "bg-info" },
  { key: "absent", label: "Absent", bar: "bg-danger" },
  { key: "not_marked", label: "Not marked", bar: "bg-line-strong" },
];

/** Who is in today: present, half day, on leave, absent and not marked yet, as one bar. */
export function TodayPanel({ s, company, className }) {
  const t = s.today_attendance;
  const off = !t.expected;
  const total = TODAY_PARTS.reduce((n, p) => n + t[p.key], 0);
  const marked = total - t.not_marked;
  return (
    <Panel className={className}
      className={className}
      title={`Today · ${officeDate(s.today, s.calendar)}`}
      icon={CalendarDays}
      action={<PanelLink to={companyPath(company.id, `attendance?date=${s.today}`)}>Open attendance</PanelLink>}
    >
      {off && total === 0 ? (
        <div className="flex flex-1 items-center gap-4 px-5 py-6">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-ok-soft text-ok">
            <PartyPopper className="size-5" aria-hidden />
          </span>
          <div>
            <p className="text-[0.9375rem] font-semibold">{t.holiday ? `Holiday: ${t.holiday}` : "Weekly off"}</p>
            <p className="text-[0.8125rem] text-muted">No one is due at work today.</p>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-4 px-5 py-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-3xl leading-none font-semibold tracking-tight tabular-nums">
                {marked}
                <span className="text-lg font-medium text-faint"> / {total}</span>
              </p>
              <p className="mt-1.5 text-[0.8125rem] text-muted">{t.not_marked ? `marked · ${plural(t.not_marked, "person", "people")} still to mark` : "everyone is marked"}</p>
            </div>
            {t.not_marked > 0 ? (
              <Link
                to={companyPath(company.id, `attendance?date=${s.today}`)}
                className="inline-flex h-9 items-center justify-center rounded-lg bg-accent px-3.5 text-[0.8125rem] font-semibold text-white shadow-sm shadow-accent/25 hover:bg-accent-hover"
              >
                Mark attendance
              </Link>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-ok">
                <CheckCircle2 className="size-4" aria-hidden /> Done for today
              </span>
            )}
          </div>
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-paper" role="img" aria-label={TODAY_PARTS.map((p) => `${t[p.key]} ${p.label.toLowerCase()}`).join(", ")}>
            {TODAY_PARTS.map((p) => (t[p.key] ? <div key={p.key} className={cn("h-full", p.bar)} style={{ width: `${(t[p.key] / Math.max(1, total)) * 100}%` }} /> : null))}
          </div>
          <dl className="grid grid-cols-3 gap-x-3 gap-y-2.5 sm:grid-cols-5">
            {TODAY_PARTS.map((p) => (
              <div key={p.key} className="min-w-0">
                <dt className="flex items-center gap-1.5 truncate text-xs text-muted">
                  <span className={cn("size-2 shrink-0 rounded-full", p.bar)} aria-hidden />
                  {p.label}
                </dt>
                <dd className={cn("mt-0.5 text-lg font-semibold tabular-nums", !t[p.key] && "text-faint")}>{t[p.key]}</dd>
              </div>
            ))}
          </dl>
          {t.holiday && <p className="text-xs text-muted">Today is also a holiday: {t.holiday}.</p>}
        </div>
      )}
    </Panel>
  );
}

function LeaveRow({ p, company, cal, today, upcoming }) {
  const kind = STATUS[p.status];
  return (
    <li>
      <Link to={companyPath(company.id, `employees/${p.employee_id}`)} className="flex items-center gap-3 px-5 py-2.5 hover:bg-paper">
        <Avatar name={p.full_name} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.8125rem] font-medium">{p.full_name}</span>
          <span className="flex items-center gap-1.5 truncate text-xs text-muted">
            <span className={cn("size-1.5 shrink-0 rounded-full", kind.dot)} aria-hidden />
            {kind.label}
            {p.note ? ` · ${p.note}` : ""}
          </span>
        </span>
        <span className="shrink-0 text-right">
          {upcoming ? (
            <>
              <span className="block text-xs font-medium text-ink">{inDays(between(today, p.from))}</span>
              <span className="block text-[0.71875rem] text-muted tabular-nums">{range(p.from, p.to, cal)}</span>
            </>
          ) : (
            <>
              <span className="block text-xs font-medium text-ink tabular-nums">Until {officeDate(p.to, cal)}</span>
              <span className="block text-[0.71875rem] text-muted">Back {between(today, p.to) === 0 ? "tomorrow" : officeDate(shiftDate(p.to, 1), cal)}</span>
            </>
          )}
        </span>
      </Link>
    </li>
  );
}

/** Who's on leave today and who's going in the next 30 days. */
export function LeavePanel({ s, company, onAdd, className }) {
  const nothing = !s.on_leave.length && !s.upcoming_leave.length;
  return (
    <Panel className={className}
      className={className}
      title="Who's on leave"
      icon={CalendarRange}
      action={
        <button type="button" onClick={onAdd} className="cursor-pointer text-xs font-medium text-accent hover:underline">
          Add leave
        </button>
      }
    >
      {nothing ? (
        <p className="flex flex-1 items-center justify-center px-5 py-8 text-center text-[0.8125rem] text-muted">No one is on leave today or in the next 30 days.</p>
      ) : (
        <div className="flex-1">
          <p className="bg-paper/60 px-5 py-1.5 text-[0.6875rem] font-semibold tracking-wide text-muted uppercase">On leave today · {s.on_leave.length}</p>
          {s.on_leave.length ? (
            <ul className="divide-y divide-line">
              {s.on_leave.map((p) => (
                <LeaveRow key={`${p.employee_id}-${p.from}`} p={p} company={company} cal={s.calendar} today={s.today} />
              ))}
            </ul>
          ) : (
            <p className="px-5 py-3 text-[0.8125rem] text-muted">Everyone is in today.</p>
          )}
          {s.upcoming_leave.length > 0 && (
            <>
              <p className="border-t border-line bg-paper/60 px-5 py-1.5 text-[0.6875rem] font-semibold tracking-wide text-muted uppercase">Coming up · next 30 days</p>
              <ul className="divide-y divide-line">
                {s.upcoming_leave.map((p) => (
                  <LeaveRow key={`${p.employee_id}-${p.from}`} p={p} company={company} cal={s.calendar} today={s.today} upcoming />
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Panel>
  );
}

/** This month's net pay so far and whether last month's payroll is finalised. */
export function PayrollPanel({ s, company, className }) {
  const { current: c, previous: p } = s.payroll;
  const m = s.month;
  const pct = m.day ? Math.round((m.day / m.days) * 100) : 100;
  const sum = (list) => (list.length ? list.map((x) => money(x.net, x.currency)).join(" + ") : "—");
  return (
    <Panel className={className} title="Payroll" icon={Wallet} action={<PanelLink to={companyPath(company.id, `payroll?month=${c.month}`)}>Open payroll</PanelLink>}>
      <div className="flex flex-1 flex-col gap-4 px-5 py-4">
        <div>
          <p className="text-xs text-muted">{c.label} · net pay so far</p>
          <p className="mt-1 text-xl font-semibold tracking-tight tabular-nums">{sum(c.by_currency)}</p>
          {c.status === "finalized" ? (
            <Badge tone="ok" className="mt-2">Finalised</Badge>
          ) : (
            <>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-paper" aria-hidden>
                <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-1.5 text-xs text-muted">
                Day {m.day ?? m.days} of {m.days}
                {c.unmarked_days > 0 && ` · ${plural(c.unmarked_days, "day")} not marked yet`}
              </p>
            </>
          )}
        </div>
        <Link to={companyPath(company.id, `payroll?month=${p.month}`)} className="-mx-2 flex items-center gap-3 rounded-lg border-t border-line px-2 pt-3 hover:bg-paper">
          <span className="min-w-0 flex-1">
            <span className="block text-xs text-muted">{p.label}</span>
            <span className="block truncate text-[0.84375rem] font-semibold tabular-nums">{sum(p.by_currency)}</span>
          </span>
          {p.status === "finalized" ? <Badge tone="ok">Finalised</Badge> : <Badge tone="warn">Not finalised</Badge>}
        </Link>
      </div>
    </Panel>
  );
}

const MONTH_PARTS = [
  { key: "present", label: "Present", tone: "text-ok" },
  { key: "half_day", label: "Half days", tone: "text-warn" },
  { key: "absent", label: "Absent", tone: "text-danger" },
  { key: "leave", label: "Leave", tone: "text-info" },
];

/** Marks so far this month, in person-days. */
export function MonthPanel({ s, company, className }) {
  const m = s.month;
  return (
    <Panel className={className}
      className={className}
      title={`${m.label} so far`}
      icon={CalendarDays}
      action={<PanelLink to={companyPath(company.id, `attendance?view=month&month=${m.month}`)}>Month view</PanelLink>}
    >
      <div className="grid flex-1 grid-cols-2 gap-px bg-line">
        {MONTH_PARTS.map((p) => (
          <div key={p.key} className="bg-surface px-5 py-3.5">
            <p className={cn("text-xl font-semibold tabular-nums", m[p.key] ? p.tone : "text-faint")}>{m[p.key]}</p>
            <p className="text-xs text-muted">
              {p.label}
              {p.key === "leave" && m.unpaid_leave > 0 && <span className="text-faint"> · {m.unpaid_leave} unpaid</span>}
            </p>
          </div>
        ))}
      </div>
      <p className="border-t border-line px-5 py-2 text-[0.71875rem] text-faint">Person-days marked from the 1st to today.</p>
    </Panel>
  );
}

/** The next few company holidays (ongoing ones included). */
export function HolidaysPanel({ s, company, className }) {
  return (
    <Panel className={className} title="Upcoming holidays" icon={PartyPopper} action={<PanelLink to={companyPath(company.id, "attendance?holidays=1")}>All holidays</PanelLink>}>
      {s.holidays.length === 0 ? (
        <p className="flex flex-1 items-center justify-center px-5 py-8 text-center text-[0.8125rem] text-muted">No holidays added for the coming months.</p>
      ) : (
        <ul className="flex-1 divide-y divide-line">
          {s.holidays.map((h) => {
            const n = between(s.today, h.date);
            return (
              <li key={h.id} className="flex items-center gap-3 px-5 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.8125rem] font-medium">{h.name}</span>
                  <span className="block text-xs text-muted tabular-nums">
                    {range(h.date, h.end_date, s.calendar)}
                    {h.days > 1 && ` · ${h.days} days`}
                  </span>
                </span>
                <span className={cn("shrink-0 text-xs font-medium", n <= 0 ? "text-ok" : "text-muted")}>{n < 0 ? "On now" : inDays(n)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
