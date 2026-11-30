import { useEffect, useState } from "react";
import { Link, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Briefcase, CalendarDays, ChevronLeft, FileSignature, Globe, LogOut, Mail, MapPin, Phone, UserX } from "lucide-react";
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

const TABS = [
  { value: "about", label: "About" },
  { value: "job", label: "Job" },
  { value: "documents", label: "Documents" },
  { value: "assets", label: "Assets" },
];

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
    <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
      <Icon className="size-4 shrink-0 text-faint" aria-hidden />
      <span className="truncate">{children}</span>
    </span>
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

  const query = useQuery({
    queryKey: ["employee", company.id, employeeId],
    queryFn: () => api.get(`/companies/${company.id}/employees/${employeeId}`),
  });

  if (query.isPending) return <PageLoader label="Loading profile" />;
  if (query.isError) return query.error.status === 404 ? <NotFoundPage /> : <ErrorState error={query.error} onRetry={query.refetch} />;

  const e = query.data.data;
  const isCandidate = e.status === "candidate";
  const hasExit = ["on_notice", "exited"].includes(e.status);
  const tabs = hasExit ? [...TABS, { value: "exit", label: "Exit" }] : TABS;
  const tab = tabs.some((t) => t.value === params.get("tab")) ? params.get("tab") : "about";
  const backTo = isCandidate ? companyPath(company.id, "candidates") : companyPath(company.id, "employees");

  return (
    <div>
      <Link to={backTo} className="mb-4 inline-flex items-center gap-1 text-[13px] font-medium text-muted hover:text-accent">
        <ChevronLeft className="size-4" aria-hidden />
        {isCandidate ? "Candidates" : "Employees"}
      </Link>

      <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
        <div className="h-16 border-b border-line bg-[linear-gradient(110deg,var(--color-accent-soft),#f6f8fa_60%)]" aria-hidden />
        <div className="flex flex-col gap-4 px-5 pb-5 sm:flex-row sm:items-end">
          <Avatar name={e.full_name} size="xl" solid className="-mt-8 ring-4 ring-surface" />
          <div className="min-w-0 flex-1 sm:pb-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-semibold">{e.full_name}</h1>
              <Badge tone={STATUS[e.status].tone}>{STATUS[e.status].label}</Badge>
              {e.employee_code && <span className="rounded bg-paper px-1.5 py-0.5 font-mono text-xs text-muted">{e.employee_code}</span>}
            </div>
            <p className="mt-0.5 text-[13px] text-muted">{[e.designation_name, e.department_name].filter(Boolean).join(" · ") || "No designation yet"}</p>
          </div>
          {e.status === "active" && (
            <div className="flex gap-2 sm:pb-1">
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
            </div>
          )}
          {isCandidate && (
            <div className="flex flex-wrap gap-2 sm:pb-1">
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
        <nav className="flex gap-6 overflow-x-auto overflow-y-hidden border-t border-line px-5" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.value}
              role="tab"
              aria-selected={tab === t.value}
              onClick={() => setParams(t.value === "about" ? {} : { tab: t.value }, { replace: true })}
              className={cn(
                "-mb-px border-b-2 py-3 text-[13px] font-medium whitespace-nowrap transition-colors",
                tab === t.value ? "border-accent text-accent" : "border-transparent text-muted hover:text-ink"
              )}
            >
              {t.label}
              {t.value === "documents" && e.document_count > 0 && <span className="ml-1.5 rounded-full bg-paper px-1.5 text-[11px] text-muted">{e.document_count}</span>}
              {t.value === "assets" && e.asset_count > 0 && <span className="ml-1.5 rounded-full bg-paper px-1.5 text-[11px] text-muted">{e.asset_count}</span>}
            </button>
          ))}
        </nav>
      </section>

      {e.status === "on_notice" && tab !== "exit" && (
        <button
          type="button"
          onClick={() => setParams({ tab: "exit" }, { replace: true })}
          className="mt-5 flex w-full items-center gap-3 rounded-lg border border-warn/25 bg-warn-soft px-5 py-3 text-left hover:border-warn/50"
        >
          <LogOut className="size-4 text-warn" aria-hidden />
          <span className="flex-1 text-[13px] font-medium text-warn">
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
      <ExitDetailsSheet open={startingExit} onClose={() => setStartingExit(false)} employee={e} onStarted={() => setParams({ tab: "exit" }, { replace: true })} />
      <ConvertSheet open={converting} onClose={() => setConverting(false)} employee={e} company={company} />
      <NotJoinedSheet open={declining} onClose={() => setDeclining(false)} employee={e} company={company} />
    </div>
  );
}
