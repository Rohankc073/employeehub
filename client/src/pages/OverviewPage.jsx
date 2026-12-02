import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Building2,
  FileSignature,
  Package,
  Cake,
  CalendarCheck,
  CalendarRange,
  ChevronRight,
  FileWarning,
  LogOut,
  UserPlus,
  Users,
} from "lucide-react";
import { EXPIRING_DOCS, today } from "@/lib/employees";
import { Badge } from "@/components/ui/Badge";
import { useAuth } from "@/auth/AuthProvider";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { companyPath, useActiveCompany } from "@/lib/activeCompany";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { FEATURES } from "@/lib/features";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/States";
import { useNotifications } from "@/layouts/NotificationsBell";
import { cn } from "@/lib/cn";
import { calendarOf } from "@/lib/attendance";
import { ASSET_TYPES } from "@/lib/assets";
import { LeaveSheet } from "@/pages/company/attendance/LeaveSheet";
import { HolidaysPanel, LeavePanel, MonthPanel, Panel, PayrollPanel, TodayPanel } from "./OverviewPanels";

/** Things HR still has to do for this company (missing attendance, payroll to finalise). */
function TodoCard({ company }) {
  const { data } = useNotifications();
  if (!data) return null;
  const items = data.items.filter((i) => i.company_id === company.id && i.kind !== "attendance_today");
  if (!items.length) return null;
  return (
    <section className="mb-5 overflow-hidden rounded-xl border border-warn/25 bg-surface shadow-card">
      <p className="border-b border-line bg-warn-soft/40 px-5 py-2 text-[0.6875rem] font-semibold tracking-wide text-warn uppercase">To do</p>
      {items.map((i, n) => (
        <Link key={i.id} to={i.link} className={cn("flex items-center gap-3 px-5 py-3 text-sm hover:bg-paper", n > 0 && "border-t border-line")}>
          <span className={cn("size-2 shrink-0 rounded-full", i.tone === "danger" ? "bg-danger" : "bg-info")} />
          <span className="min-w-0 flex-1">
            <span className="font-semibold text-ink">{i.title}</span> <span className="text-muted">· {i.body}</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
        </Link>
      ))}
    </section>
  );
}

function greeting(h) {
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function Stat({ icon: Icon, label, value, to, tone, hint, onClick }) {
  const body = (
    <div className="group relative flex h-full flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-card sm:gap-4 sm:p-5 transition-all hover:-translate-y-px hover:shadow-pop">
      <div className="flex items-center justify-between">
        <span className="flex size-10 items-center justify-center rounded-xl" style={{ backgroundColor: `${tone}14`, color: tone }}>
          <Icon className="size-5" aria-hidden />
        </span>
        {(to || onClick) && <ArrowUpRight className="size-4 text-faint transition-colors group-hover:text-accent" aria-hidden />}
      </div>
      <div>
        <p className="text-2xl leading-none font-semibold tracking-tight tabular-nums sm:text-3xl">{value}</p>
        <p className="mt-2 text-[0.8125rem] font-medium text-muted">{label}</p>
        {hint && <p className="mt-0.5 hidden text-xs text-faint sm:block">{hint}</p>}
      </div>
    </div>
  );
  if (onClick)
    return (
      <button type="button" onClick={onClick} className="block w-full cursor-pointer rounded-xl text-left">
        {body}
      </button>
    );
  return to ? (
    <Link to={to} className="block rounded-xl">
      {body}
    </Link>
  ) : (
    body
  );
}

function QuickAction({ to, icon: Icon, children }) {
  return (
    <Link
      to={to}
      className="flex items-center gap-2 rounded-lg bg-white/10 px-3 py-2.5 text-[0.8125rem] sm:gap-2.5 sm:px-3.5 font-medium text-white ring-1 ring-white/15 transition-colors ring-inset hover:bg-white/20"
    >
      <Icon className="size-4 shrink-0 text-nav-active" aria-hidden />
      <span className="truncate">{children}</span>
    </Link>
  );
}

function PeopleList({ rows = [], company, empty, meta }) {
  if (!rows.length)
    return (
      <p className="px-5 py-8 text-center text-[0.8125rem] text-muted">{empty}</p>
    );
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.id}>
          <Link
            to={companyPath(company.id, `employees/${r.id}`)}
            className="flex items-center gap-3 px-5 py-2.5 hover:bg-paper"
          >
            <Avatar name={r.full_name} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[0.8125rem] font-medium">
                {r.full_name}
              </span>
              <span className="block truncate text-xs text-muted">
                {r.designation_name || "—"}
              </span>
            </span>
            <span className="shrink-0 text-xs text-muted">{meta(r)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function OverviewPage() {
  const { user, isSuperAdmin } = useAuth();
  const { company } = useActiveCompany();
  const navigate = useNavigate();
  const now = new Date();
  const [leaveOpen, setLeaveOpen] = useState(false);

  const stats = useQuery({
    queryKey: ["stats", company?.id],
    queryFn: () => api.get(`/companies/${company.id}/stats`),
    enabled: Boolean(company),
  });

  const header = (
    <div className="mb-6 flex flex-col gap-1">
      <p className="text-[0.8125rem] text-muted">
        {now.toLocaleDateString("en-GB", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
        })}
      </p>
      <h1 className="text-xl font-semibold">
        {greeting(now.getHours())}, {user.name.split(" ")[0]}
      </h1>
    </div>
  );

  if (!company) {
    return (
      <div>
        {header}
        <EmptyState
          icon={Building2}
          title={
            isSuperAdmin
              ? "Add your first company"
              : "You haven't been given a company yet"
          }
          action={
            isSuperAdmin && (
              <Button onClick={() => navigate("/admin/companies?new=1")}>
                Add company
              </Button>
            )
          }
        >
          {isSuperAdmin
            ? "Each company keeps its own employees, documents and salaries. HR accounts are then linked to one or more companies."
            : "Ask your super admin to link your account to a company."}
        </EmptyState>
      </div>
    );
  }

  const s = stats.data?.data;

  return (
    <div>
      <section className="relative mb-6 overflow-hidden rounded-2xl bg-brand px-5 py-6 text-white shadow-pop sm:px-8 sm:py-7">
        <div className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full border border-white/10" aria-hidden />
        <div className="pointer-events-none absolute -right-4 -bottom-28 size-64 rounded-full border border-white/10" aria-hidden />
        <div className="relative flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <p className="text-[0.8125rem] text-white/70">
              {now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white sm:text-[1.75rem]">
              {greeting(now.getHours())}, {user.name.split(" ")[0]}
            </h1>
            <p className="mt-1 text-sm text-white/75">
              Here’s what’s happening at <span className="font-medium text-white">{company.name}</span>.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <QuickAction to={companyPath(company.id, "attendance")} icon={CalendarCheck}>Attendance</QuickAction>
            <QuickAction to={companyPath(company.id, "candidates?open=candidate")} icon={UserPlus}>Add candidate</QuickAction>
            {FEATURES.offerLetters && (
              <QuickAction to={companyPath(company.id, "offer-letters?open=letter")} icon={FileSignature}>Offer letter</QuickAction>
            )}
            <QuickAction to={companyPath(company.id, "employees?open=employee")} icon={Users}>Add employee</QuickAction>
            <QuickAction to={companyPath(company.id, "assets?open=give")} icon={Package}>Give asset</QuickAction>
            <QuickAction to={companyPath(company.id, "exits?open=start")} icon={LogOut}>Start exit</QuickAction>
          </div>
        </div>
      </section>

      <TodoCard company={company} />

      {stats.isPending ? (
        <PageLoader label="Loading dashboard" />
      ) : stats.isError ? (
        <ErrorState error={stats.error} onRetry={stats.refetch} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4 2xl:gap-5">
            <Stat
              icon={Users}
              label="Employees"
              hint={s.joined_this_month ? `${s.joined_this_month} joined this month` : "Working here now"}
              value={s.headcount}
              tone="#1E4BD2"
              to={companyPath(company.id, "employees")}
            />
            <Stat
              icon={CalendarRange}
              label="On leave today"
              hint={s.upcoming_leave.length ? `${s.upcoming_leave.length} more in the next 30 days` : "Nobody else planned"}
              value={s.on_leave.length}
              tone="#0B6AA8"
              onClick={() => setLeaveOpen(true)}
            />
            <Stat
              icon={UserPlus}
              label="Candidates"
              hint="Offered, not joined yet"
              value={s.candidates}
              tone="#138A4A"
              to={companyPath(company.id, "candidates")}
            />
            <Stat
              icon={LogOut}
              label="On notice"
              hint="Serving notice period"
              value={s.on_notice}
              tone="#B96C00"
              to={companyPath(company.id, "exits")}
            />
          </div>

          <div className="mt-5 grid items-stretch gap-5 lg:grid-cols-5 2xl:gap-6">
            <TodayPanel s={s} company={company} className="lg:col-span-3" />
            <LeavePanel s={s} company={company} onAdd={() => setLeaveOpen(true)} className="lg:col-span-2" />
          </div>

          <div className="mt-5 grid items-stretch gap-5 md:grid-cols-2 xl:grid-cols-3 2xl:gap-6">
            <PayrollPanel s={s} company={company} />
            <MonthPanel s={s} company={company} />
            <HolidaysPanel s={s} company={company} className="md:col-span-2 xl:col-span-1" />
          </div>

          {s.expiring_documents.length > 0 && (
            <section className="mt-5 rounded-xl border border-warn/25 bg-surface shadow-card">
              <header className="flex items-center gap-2 border-b border-line px-5 py-3">
                <FileWarning className="size-4 text-warn" aria-hidden />
                <h2 className="text-sm font-semibold">
                  Passports expiring in the next 60 days
                </h2>
              </header>
              <ul className="divide-y divide-line">
                {s.expiring_documents.map((d) => {
                  const days = Math.round(
                    (new Date(d.expires_on) - new Date(today())) / 864e5,
                  );
                  return (
                    <li key={`${d.id}-${d.document}`}>
                      <Link
                        to={companyPath(company.id, `employees/${d.id}`)}
                        className="flex items-center gap-3 px-5 py-2.5 hover:bg-paper"
                      >
                        <Avatar name={d.full_name} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[0.8125rem] font-medium">
                            {d.full_name}
                          </span>
                          <span className="block text-xs text-muted">
                            {EXPIRING_DOCS[d.document]}
                          </span>
                        </span>
                        <span className="text-right">
                          <span className="block text-xs text-muted">
                            {formatDate(d.expires_on)}
                          </span>
                          {days < 0 ? (
                            <Badge tone="danger">Expired {-days}d ago</Badge>
                          ) : (
                            <Badge tone="warn">
                              {days === 0 ? "Today" : `In ${days}d`}
                            </Badge>
                          )}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <div className="mt-5 grid items-start gap-5 xl:grid-cols-3 2xl:mt-6 2xl:gap-6">
            <div className="grid gap-5 sm:grid-cols-2 xl:col-span-2 2xl:gap-6">
              <Panel
                title="Upcoming joinings"
                action={
                  <Link
                    to={companyPath(company.id, "candidates")}
                    className="text-xs font-medium text-accent hover:underline"
                  >
                    All candidates
                  </Link>
                }
              >
                <PeopleList
                  rows={s.upcoming_joinings}
                  company={company}
                  empty="No one is scheduled to join."
                  meta={(r) => formatDate(r.expected_joining_date)}
                />
              </Panel>
              <Panel
                title="Leaving soon"
                action={
                  <Link
                    to={companyPath(company.id, "exits")}
                    className="text-xs font-medium text-accent hover:underline"
                  >
                    All exits
                  </Link>
                }
              >
                <PeopleList
                  rows={s.leaving}
                  company={company}
                  empty="No one is leaving."
                  meta={(r) => formatDate(r.last_working_day)}
                />
              </Panel>
              <div className="sm:col-span-2">
                <Panel
                  title="Recently joined"
                  action={
                    <Link
                      to={companyPath(company.id, "employees")}
                      className="text-xs font-medium text-accent hover:underline"
                    >
                      All employees
                    </Link>
                  }
                >
                  <PeopleList
                    rows={s.recent_joiners}
                    company={company}
                    empty="No employees yet."
                    meta={(r) => formatDate(r.joining_date)}
                  />
                </Panel>
              </div>
            </div>
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-1 2xl:gap-6">
              <Panel title="Team by department">
                {s.by_department.length === 0 ? (
                  <p className="px-5 py-8 text-center text-[0.8125rem] text-muted">
                    Add employees to see the breakdown.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-3 px-5 py-4">
                    {s.by_department.map((d) => (
                      <li key={d.name}>
                        <div className="mb-1 flex justify-between text-[0.8125rem]">
                          <span className="truncate">{d.name}</span>
                          <span className="font-medium tabular-nums">
                            {d.count}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-paper">
                          <div
                            className="h-1.5 rounded-full bg-accent"
                            style={{
                              width: `${(d.count / Math.max(1, s.headcount)) * 100}%`,
                            }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
              <Panel
                title="Assets with employees"
                action={
                  <Link
                    to={companyPath(company.id, "assets")}
                    className="text-xs font-medium text-accent hover:underline"
                  >
                    View
                  </Link>
                }
              >
                <ul className="grid grid-cols-2 gap-2 p-3">
                  {ASSET_TYPES.filter((t) => t.value !== "other" || s.assets.by_type?.other).map((t) => {
                    const Icon = t.icon;
                    const count = s.assets.by_type?.[t.value] ?? 0;
                    return (
                      <li key={t.value}>
                        <Link
                          to={companyPath(company.id, `assets?type=${t.value}`)}
                          className="flex items-center gap-2.5 rounded-lg border border-line px-2.5 py-2 hover:border-line-strong hover:bg-paper"
                        >
                          <span
                            className="flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset"
                            style={{ backgroundImage: `linear-gradient(135deg, ${t.color}10, ${t.color}24)`, color: t.color, "--tw-ring-color": `${t.color}30` }}
                          >
                            <Icon className="size-5" />
                          </span>
                          <span className="min-w-0">
                            <span className={cn("block text-[0.9375rem] leading-tight font-semibold tabular-nums", !count && "text-faint")}>{count}</span>
                            <span className="block truncate text-[0.71875rem] text-muted">{t.plural}</span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                <p className="border-t border-line px-5 py-2 text-xs text-muted">
                  {s.assets.assigned} {s.assets.assigned === 1 ? "item" : "items"} with {s.assets.holders} {s.assets.holders === 1 ? "person" : "people"}
                </p>
              </Panel>
              <Panel title="Birthdays coming up">
                {s.birthdays.length === 0 ? (
                  <p className="px-5 py-6 text-center text-[0.8125rem] text-muted">
                    No birthdays in the next 30 days.
                  </p>
                ) : (
                  <ul className="divide-y divide-line">
                    {s.birthdays.map((b) => (
                      <li
                        key={b.id}
                        className="flex items-center gap-3 px-5 py-2.5"
                      >
                        <Cake className="size-4 text-[#B4235A]" aria-hidden />
                        <span className="flex-1 truncate text-[0.8125rem] font-medium">
                          {b.full_name}
                        </span>
                        <span className="text-xs text-muted">
                          {b.in_days === 0
                            ? "Today"
                            : b.in_days === 1
                              ? "Tomorrow"
                              : `In ${b.in_days} days`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
          </div>
        </>
      )}
      <LeaveSheet open={leaveOpen} onClose={() => setLeaveOpen(false)} companyId={company.id} calendar={calendarOf(company)} />
    </div>
  );
}
