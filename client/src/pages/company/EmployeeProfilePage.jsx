import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Briefcase, Building2, CalendarDays, CalendarRange, ChevronLeft, FileSignature, FileText, Globe, LogOut, Mail, MapPin, Package, Phone, Trash2, UserRound, UserX } from "lucide-react";
import { countryName, flagOf } from "@/lib/countries";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { applyServerErrors } from "@/lib/form";
import { formatDate } from "@/lib/format";
import { companyPath } from "@/lib/activeCompany";
import { STATUS, today } from "@/lib/employees";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { FieldGrid } from "@/components/ui/FormFields";
import { Sheet } from "@/components/ui/Sheet";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { ErrorState, PageLoader } from "@/components/ui/States";
import NotFoundPage from "@/pages/NotFoundPage";
import { JobTab, OverviewTab } from "./profile/DetailsTabs";
import { DocumentsTab } from "./profile/DocumentsTab";
import { AssetsTab } from "./profile/AssetsTab";
import { ExitDetailsSheet, ExitTab } from "./profile/ExitTab";
import { daysUntil } from "@/lib/exits";
import { FEATURES } from "@/lib/features";
import { CreateLetterSheet } from "./offers/OfferSheets";
import { LeaveSheet } from "./attendance/LeaveSheet";
import { leaveRange, leaveWhen, useLeavePeriods } from "./attendance/LeavePeriods";
import { STATUS as MARKS, adDate, calendarOf, shiftDate } from "@/lib/attendance";
import { formatBs } from "@/lib/nepaliCalendar";
import { useDeleteCandidate } from "./useDeleteCandidate";

const TABS = [
  { value: "about", label: "About", icon: UserRound },
  { value: "job", label: "Job", icon: Briefcase },
  { value: "documents", label: "Documents", icon: FileText },
  { value: "assets", label: "Assets", icon: Package },
];
const EXIT_TAB = { value: "exit", label: "Exit", icon: LogOut };
const count = (n, one, many = `${one}s`) => (n ? `${n} ${n === 1 ? one : many}` : null);

/** The short line under each tab, so HR sees what's inside before opening it. */
function tabHint(t, e) {
  if (t === "about") return "Personal info";
  if (t === "job") return e.designation_name || "Role & salary";
  if (t === "documents") return count(e.document_count, "file") ?? "No files yet";
  if (t === "assets") return count(e.asset_count, "item") ?? "None given";
  if (t === "exit") return e.last_working_day ? `Last day ${formatDate(e.last_working_day)}` : "Exit details";
  return "";
}

function ConvertSheet({ open, onClose, employee, company }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { register, handleSubmit, reset, setError, formState } = useForm();
  useEffect(() => {
    if (open) reset({ joining_date: employee.expected_joining_date || today(), probation_end_date: "", employee_code: "" });
  }, [open, employee, reset]);

  const convert = useMutation({
    mutationFn: (v) => api.post(`/companies/${company.id}/employees/${employee.id}/convert`, v),
    onSuccess: ({ data }) => {
      toast.success(`${data.full_name} is now an employee · ${data.employee_code}`);
      qc.invalidateQueries({ queryKey: ["employee", company.id] });
      qc.invalidateQueries({ queryKey: ["employees", company.id] });
      qc.invalidateQueries({ queryKey: ["stats", company.id] });
      onClose();
    },
    onError: (err) => {
      if (err.code === "CONFLICT") return setError("employee_code", { message: err.message });
      if (!applyServerErrors(err, setError)) toast.error(err.message);
    },
  });

  return (
    <Sheet
      open={open}
      onClose={() => !convert.isPending && onClose()}
      width="max-w-md"
      title="Mark as joined"
      description={`${employee.full_name} becomes an employee and gets an employee ID. Everything already entered carries over.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={convert.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="convert-form" loading={convert.isPending}>
            Convert to employee
          </Button>
        </>
      }
    >
      <form
        id="convert-form"
        onSubmit={handleSubmit(async (v) => {
          const ok = await confirm({
            title: `Mark ${employee.full_name} as joined?`,
            body: (
              <>
                They move from Candidates to Employees with a joining date of{" "}
                <span className="font-medium text-ink">{formatDate(v.joining_date)}</span> and get employee ID{" "}
                <span className="font-mono font-medium text-ink">{v.employee_code || `${company.code}-… (next number)`}</span>.
              </>
            ),
            confirmLabel: "Yes, mark as joined",
          });
          if (ok) convert.mutate(v);
        })}
        noValidate
      >
        <FieldGrid
          register={register}
          errors={formState.errors}
          fields={[
            { name: "joining_date", label: "Joining date", type: "date", required: true, span: 2 },
            { name: "probation_end_date", label: "Probation ends", type: "date", span: 2 },
            { name: "employee_code", label: "Employee ID", placeholder: `Auto: next ${company.code}-…`, hint: "Leave empty to generate the next one.", mono: true, span: 2 },
          ]}
        />
      </form>
    </Sheet>
  );
}

function NotJoinedSheet({ open, onClose, employee, company }) {
  const qc = useQueryClient();
  const { register, handleSubmit, reset, formState } = useForm();
  useEffect(() => {
    if (open) reset({ reason: "" });
  }, [open, reset]);
  const save = useMutation({
    mutationFn: (v) => api.post(`/companies/${company.id}/employees/${employee.id}/not-joined`, v),
    onSuccess: () => {
      toast.success(`${employee.full_name} marked as did not join`);
      qc.invalidateQueries({ queryKey: ["employee", company.id] });
      qc.invalidateQueries({ queryKey: ["employees", company.id] });
      qc.invalidateQueries({ queryKey: ["stats", company.id] });
      onClose();
    },
    onError: (err) => toast.error(err.message),
  });
  return (
    <Sheet
      open={open}
      onClose={() => !save.isPending && onClose()}
      width="max-w-md"
      title="Did not join"
      description="The record is kept under Former employees for reference."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button variant="danger" type="submit" form="not-joined-form" loading={save.isPending}>
            Mark as did not join
          </Button>
        </>
      }
    >
      <form id="not-joined-form" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
        <FieldGrid register={register} errors={formState.errors} fields={[{ name: "reason", label: "Reason", type: "textarea", span: 2, placeholder: "e.g. Accepted another offer" }]} />
      </form>
    </Sheet>
  );
}

function Fact({ icon: Icon, children }) {
  if (!children) return null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-[0.8125rem] text-muted">
      <Icon className="size-4 shrink-0 text-faint" aria-hidden />
      <span className="truncate">{children}</span>
    </span>
  );
}

/** "On paid leave until 8 Dec · back 9 Dec", or the next leave planned in the coming 30 days. */
function LeaveNow({ data, calendar, onOpen }) {
  if (!data) return null;
  const { today, periods } = data;
  const now = periods.find((p) => leaveWhen(p, today) === "now");
  const next = !now && periods.filter((p) => p.from > today && p.from <= shiftDate(today, 30)).sort((a, b) => (a.from < b.from ? -1 : 1))[0];
  const p = now || next;
  if (!p) return null;
  const date = (d) => (calendar === "bs" ? formatBs(d) : adDate(d, "short"));
  const kind = MARKS[p.status];
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "mt-2 inline-flex max-w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[0.78125rem] font-medium ring-1 ring-inset transition-colors",
        now ? "bg-accent-soft text-ink ring-accent/25 hover:bg-accent-soft/70" : "bg-paper text-ink ring-line-strong hover:bg-line/40"
      )}
    >
      <span className={cn("size-2 shrink-0 rounded-full", kind.dot)} aria-hidden />
      <span className="min-w-0">
        {now ? (
          <>
            <strong className="font-semibold">On {kind.label.toLowerCase()}</strong> until {date(p.to)}
            <span className="text-muted"> · back {date(shiftDate(p.to, 1))}</span>
          </>
        ) : (
          <>
            <strong className="font-semibold">{kind.label}</strong> coming up: {leaveRange(p, calendar)}
          </>
        )}
      </span>
    </button>
  );
}

function DeleteButton({ onClick, loading }) {
  return (
    <Button variant="secondary" onClick={onClick} loading={loading} className="border-danger/30 text-danger hover:border-danger/50 hover:bg-danger-soft">
      <Trash2 className="size-4" aria-hidden />
      Delete
    </Button>
  );
}

export default function EmployeeProfilePage() {
  const { company } = useOutletContext();
  const { employeeId } = useParams();
  const [params, setParams] = useSearchParams();
  const [converting, setConverting] = useState(false);
  const [startingExit, setStartingExit] = useState(false);
  const [makingLetter, setMakingLetter] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);

  const query = useQuery({
    queryKey: ["employee", company.id, employeeId],
    queryFn: () => api.get(`/companies/${company.id}/employees/${employeeId}`),
  });
  const leave = useLeavePeriods(company.id, employeeId);
  const navigate = useNavigate();
  const del = useDeleteCandidate(company.id, { onDeleted: () => navigate(companyPath(company.id, "candidates"), { replace: true }) });

  if (query.isPending) return <PageLoader label="Loading profile" />;
  if (query.isError) return query.error.status === 404 ? <NotFoundPage /> : <ErrorState error={query.error} onRetry={query.refetch} />;

  const e = query.data.data;
  const isCandidate = e.status === "candidate";
  const hasExit = ["on_notice", "exited"].includes(e.status);
  const tabs = hasExit ? [...TABS, EXIT_TAB] : TABS;
  const tab = tabs.some((t) => t.value === params.get("tab")) ? params.get("tab") : "about";
  const backTo = isCandidate ? companyPath(company.id, "candidates") : companyPath(company.id, "employees");

  return (
    <div>
      <Link to={backTo} className="mb-4 inline-flex items-center gap-1 text-[0.8125rem] font-medium text-muted hover:text-accent">
        <ChevronLeft className="size-4" aria-hidden />
        {isCandidate ? "Candidates" : "Employees"}
      </Link>

      <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
        <div className="relative h-24 overflow-hidden bg-brand sm:h-28">
          {/* Soft dot grid and rings, the same feel as the home page banner. */}
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.14] [mask-image:linear-gradient(to_left,black,transparent_75%)]"
            style={{ backgroundImage: "radial-gradient(circle, #fff 1px, transparent 1.4px)", backgroundSize: "16px 16px" }}
            aria-hidden
          />
          <div className="pointer-events-none absolute -top-20 right-10 size-56 rounded-full border border-white/10" aria-hidden />
          <div className="pointer-events-none absolute -right-10 -bottom-24 size-48 rounded-full border border-white/10" aria-hidden />
          <div className="absolute top-3.5 right-4 flex max-w-[70%] flex-wrap justify-end gap-1.5 sm:top-4 sm:right-5">
            <span className="inline-flex items-center gap-1.5 truncate rounded-full bg-white/10 px-2.5 py-1 text-[0.75rem] font-medium text-white/90 ring-1 ring-white/15 ring-inset">
              <Building2 className="size-3.5 shrink-0" aria-hidden />
              {company.name}
            </span>
            {e.department_name && (
              <span className="hidden truncate rounded-full bg-white/10 px-2.5 py-1 text-[0.75rem] font-medium text-white/90 ring-1 ring-white/15 ring-inset sm:inline-flex">
                {e.department_name}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-4 px-5 pb-5 sm:flex-row sm:items-end">
          <Avatar name={e.full_name} size="xl" solid className="relative z-10 -mt-10 shadow-card ring-4 ring-surface" />
          <div className="min-w-0 flex-1 sm:pt-4 sm:pb-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-semibold">{e.full_name}</h1>
              <Badge tone={STATUS[e.status].tone}>{STATUS[e.status].label}</Badge>
              {e.employee_code && <span className="rounded bg-paper px-1.5 py-0.5 font-mono text-xs text-muted">{e.employee_code}</span>}
            </div>
            <LeaveNow data={leave.data} calendar={calendarOf(company)} onOpen={() => setLeaveOpen(true)} />
            <p className="mt-0.5 text-[0.8125rem] text-muted">{[e.designation_name, e.department_name].filter(Boolean).join(" · ") || "No designation yet"}</p>
          </div>
          {(e.status === "active" || e.status === "on_notice") && (
            <div className="flex flex-wrap gap-2 sm:pb-1">
              <Button variant="secondary" onClick={() => setLeaveOpen(true)}>
                <CalendarRange className="size-4" aria-hidden />
                Leave
              </Button>
              {e.status === "active" && (
                <>
              {FEATURES.offerLetters && (
                <Button variant="secondary" onClick={() => setMakingLetter(true)}>
                  <FileSignature className="size-4" aria-hidden />
                  Offer letter
                </Button>
              )}
              <Button variant="secondary" onClick={() => setStartingExit(true)}>
                <LogOut className="size-4" aria-hidden />
                Start exit
              </Button>
                </>
              )}
            </div>
          )}
          {e.status === "not_joined" && (
            <div className="flex flex-wrap gap-2 sm:pb-1">
              <DeleteButton onClick={() => del.remove(e)} loading={del.isPending} />
            </div>
          )}
          {isCandidate && (
            <div className="flex flex-wrap gap-2 sm:pb-1">
              <DeleteButton onClick={() => del.remove(e)} loading={del.isPending} />
              {FEATURES.offerLetters && (
                <Button variant="secondary" onClick={() => setMakingLetter(true)}>
                  <FileSignature className="size-4" aria-hidden />
                  Offer letter
                </Button>
              )}
              <Button variant="secondary" onClick={() => setDeclining(true)}>
                <UserX className="size-4" aria-hidden />
                Did not join
              </Button>
              <Button onClick={() => setConverting(true)}>
                <BadgeCheck className="size-4" aria-hidden />
                Mark as joined
              </Button>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-line px-5 py-3">
          <Fact icon={Mail}>{e.work_email || e.personal_email}</Fact>
          <Fact icon={Phone}>{e.phone}</Fact>
          <Fact icon={Globe}>{e.nationality && `${flagOf(e.nationality)} ${countryName(e.nationality)}`}</Fact>
          <Fact icon={MapPin}>{e.work_location}</Fact>
          <Fact icon={Briefcase}>{e.manager_name && `Reports to ${e.manager_name}`}</Fact>
          <Fact icon={CalendarDays}>
            {isCandidate ? e.expected_joining_date && `Expected to join ${formatDate(e.expected_joining_date)}` : e.joining_date && `Joined ${formatDate(e.joining_date)}`}
          </Fact>
        </div>
        <nav
          role="tablist"
          aria-label="Profile sections"
          className={cn("grid grid-cols-2 gap-2 border-t border-line bg-paper/70 p-3", tabs.length === 5 ? "sm:grid-cols-3 lg:grid-cols-5" : "sm:grid-cols-4")}
        >
          {tabs.map((t) => {
            const on = tab === t.value;
            const Icon = t.icon;
            const badge = t.value === "documents" ? e.document_count : t.value === "assets" ? e.asset_count : 0;
            return (
              <button
                key={t.value}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setParams(t.value === "about" ? {} : { tab: t.value }, { replace: true })}
                className={cn(
                  "group flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-all",
                  on ? "border-accent/40 bg-surface shadow-card ring-2 ring-accent/15" : "border-line bg-surface/60 hover:border-line-strong hover:bg-surface"
                )}
              >
                <span
                  className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-lg transition-colors",
                    on ? "bg-accent text-white" : t.value === "exit" ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent"
                  )}
                >
                  <Icon className="size-[1.125rem]" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("flex items-center gap-1.5 text-[0.875rem] font-semibold", on ? "text-accent" : "text-ink")}>
                    {t.label}
                    {badge > 0 && (
                      <span className={cn("rounded-full px-1.5 text-[0.6875rem] font-semibold tabular-nums", on ? "bg-accent text-white" : "bg-line text-ink/70")}>{badge}</span>
                    )}
                  </span>
                  <span className="block truncate text-[0.75rem] text-muted">{tabHint(t.value, e)}</span>
                </span>
              </button>
            );
          })}
        </nav>
      </section>

      {e.status === "on_notice" && tab !== "exit" && (
        <button
          type="button"
          onClick={() => setParams({ tab: "exit" }, { replace: true })}
          className="mt-5 flex w-full items-center gap-3 rounded-lg border border-warn/25 bg-warn-soft px-5 py-3 text-left hover:border-warn/50"
        >
          <LogOut className="size-4 text-warn" aria-hidden />
          <span className="flex-1 text-[0.8125rem] font-medium text-warn">
            Leaving · last working day {formatDate(e.last_working_day)}
            {e.last_working_day && daysUntil(e.last_working_day) >= 0 ? ` (in ${daysUntil(e.last_working_day)} days)` : ""}
          </span>
          <span className="text-xs font-medium text-warn">Open exit checklist →</span>
        </button>
      )}

      <div className="mt-5">
        {tab === "about" && <OverviewTab employee={e} />}
        {tab === "job" && <JobTab employee={e} />}
        {tab === "documents" && <DocumentsTab employee={e} />}
        {tab === "assets" && <AssetsTab employee={e} />}
        {tab === "exit" && <ExitTab employee={e} />}
      </div>

      {FEATURES.offerLetters && <CreateLetterSheet open={makingLetter} onClose={() => setMakingLetter(false)} companyId={company.id} employee={e} />}
      <LeaveSheet open={leaveOpen} onClose={() => setLeaveOpen(false)} companyId={company.id} calendar={calendarOf(company)} employee={e} />
      <ExitDetailsSheet open={startingExit} onClose={() => setStartingExit(false)} employee={e} onStarted={() => setParams({ tab: "exit" }, { replace: true })} />
      <ConvertSheet open={converting} onClose={() => setConverting(false)} employee={e} company={company} />
      <NotJoinedSheet open={declining} onClose={() => setDeclining(false)} employee={e} company={company} />
    </div>
  );
}
