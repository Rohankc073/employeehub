import { useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Download, FileText, Lock, LockOpen, SlidersHorizontal, Wallet } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { companyPath } from "@/lib/activeCompany";
import { days, money, monthLabel, todayIso, useMonthParam } from "@/lib/attendance";
import { formatDateTime } from "@/lib/format";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { MonthPicker } from "@/components/ui/MonthPicker";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/States";
import { Table, Td, Th } from "@/components/ui/Table";
import { AdjustSheet } from "./AdjustSheet";

function Stat({ label, value, hint, tone, className }) {
  return (
    <div className={cn("rounded-xl border border-line bg-surface px-4 py-3.5 shadow-card", className)}>
      <p className="text-[12px] font-medium text-muted">{label}</p>
      <p className={cn("mt-1 text-lg font-bold tracking-tight tabular-nums", tone)}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-faint">{hint}</p>}
    </div>
  );
}

export default function PayrollPage() {
  const { company } = useOutletContext();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [month, setMonth] = useMonthParam();
  const [adjusting, setAdjusting] = useState(null);
  const key = ["payroll", company.id, month];
  const base = `/companies/${company.id}/payroll/${month}`;

  const query = useQuery({ queryKey: key, queryFn: () => api.get(base) });
  const p = query.data?.data;
  const finalized = p?.status === "finalized";
  const currency = p?.items[0]?.currency ?? "AED";
  const notStarted = `${month}-01` > todayIso();

  const onDone = (data) => {
    qc.setQueryData(key, data);
    qc.invalidateQueries({ queryKey: ["attendance", company.id, month] });
  };
  const finalize = useMutation({
    mutationFn: () => api.post(`${base}/finalize`),
    onSuccess: (data) => {
      onDone(data);
      toast.success(`Payroll for ${monthLabel(month)} finalised`);
    },
    onError: (err) => toast.error(err.message),
  });
  const reopen = useMutation({
    mutationFn: () => api.post(`${base}/reopen`),
    onSuccess: (data) => {
      onDone(data);
      toast.success(`${monthLabel(month)} reopened`);
    },
    onError: (err) => toast.error(err.message),
  });

  const onFinalize = async () => {
    const t = p.totals;
    const warnings = [];
    if (t.unmarked_days) warnings.push(`${t.unmarked_days} working ${t.unmarked_days === 1 ? "day isn't" : "days aren't"} marked and will be paid as present.`);
    if (t.missing_salary.length) warnings.push(`No salary on file for ${t.missing_salary.join(", ")}; they'll be paid 0.`);
    const ok = await confirm({
      title: `Finalise payroll for ${monthLabel(month)}?`,
      body: (
        <>
          <span className="block">
            Net pay of <strong className="text-ink">{money(t.net, currency)}</strong> for {t.employees} {t.employees === 1 ? "person" : "people"} will be saved, and attendance
            for the month will be locked.
          </span>
          {warnings.map((w) => (
            <span key={w} className="mt-2 flex gap-2 text-warn">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {w}
            </span>
          ))}
        </>
      ),
      confirmLabel: "Finalise",
    });
    if (ok) finalize.mutate();
  };

  const onReopen = async () => {
    const ok = await confirm({
      title: `Reopen ${monthLabel(month)}?`,
      body: "The saved figures are discarded and worked out again from today's attendance and salaries. Attendance for the month can be edited again.",
      confirmLabel: "Reopen",
      tone: "danger",
    });
    if (ok) reopen.mutate();
  };

  const attendanceLink = `${companyPath(company.id, "attendance")}?view=month&month=${month}`;

  return (
    <>
      <PageHeader
        title="Payroll"
        description="Pay is worked out from each person's monthly salary and attendance. Unpaid days cost salary ÷ 30 each."
        actions={
          <>
            <MonthPicker month={month} onChange={setMonth} />
            {p && p.items.length > 0 && (
              <Button variant="secondary" onClick={() => (window.location.href = `/api${base}/export.csv`)}>
                <Download className="size-4" aria-hidden />
                Export
              </Button>
            )}
            {p && p.items.length > 0 && !finalized && (
              <Button onClick={onFinalize} loading={finalize.isPending} disabled={notStarted} title={notStarted ? "This month hasn't started yet" : undefined}>
                <Lock className="size-4" aria-hidden />
                Finalise
              </Button>
            )}
            {finalized && (
              <Button variant="secondary" onClick={onReopen} loading={reopen.isPending}>
                <LockOpen className="size-4" aria-hidden />
                Reopen
              </Button>
            )}
          </>
        }
      />

      {query.isPending ? (
        <PageLoader label="Working out pay" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={query.refetch} />
      ) : !p.items.length ? (
        <EmptyState icon={Wallet} title={`Nobody to pay in ${monthLabel(month)}`}>
          Payroll includes everyone who is active, on notice or left during the month.
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-5">
          {finalized ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-ok/20 bg-ok-soft px-4 py-3 text-sm">
              <CheckCircle2 className="size-4 shrink-0 text-ok" aria-hidden />
              <span className="flex-1 text-ink">
                Finalised {formatDateTime(p.finalized_at)}
                {p.finalized_by_name ? ` by ${p.finalized_by_name}` : ""}. These figures are saved and won't change; attendance for the month is locked.
              </span>
            </div>
          ) : (
            (p.totals.unmarked_days > 0 || p.totals.missing_salary.length > 0) && (
              <div className="flex flex-col gap-2 rounded-xl border border-warn/20 bg-warn-soft px-4 py-3 text-sm text-ink">
                {p.totals.unmarked_days > 0 && (
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <AlertTriangle className="size-4 shrink-0 text-warn" aria-hidden />
                    <span>
                      {p.totals.unmarked_days} working {p.totals.unmarked_days === 1 ? "day isn't" : "days aren't"} marked yet. They count as present.
                    </span>
                    <Link to={attendanceLink} className="font-semibold text-accent hover:underline">
                      Mark attendance
                    </Link>
                  </p>
                )}
                {p.totals.missing_salary.length > 0 && (
                  <p className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
                    <span>
                      No monthly salary on file for {p.totals.missing_salary.join(", ")}. Add it on their profile (Job tab).
                    </span>
                  </p>
                )}
              </div>
            )
          )}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <Stat label="People" value={p.totals.employees} hint={finalized ? "Finalised" : "Open month"} />
            <Stat label="Monthly salaries" value={money(p.totals.salaries, currency)} />
            <Stat label="Taken off for unpaid days" value={money(p.totals.absence_deductions, currency)} tone={p.totals.absence_deductions ? "text-danger" : undefined} hint="Incl. part months" />
            <Stat label="Extra pay − deductions" value={money(p.totals.additions - p.totals.deductions, currency)} />
            <Stat label="Net pay" value={money(p.totals.net, currency)} tone="text-accent" className="col-span-2 md:col-span-1" />
          </div>

          <Table>
            <thead>
              <tr>
                <Th>Employee</Th>
                <Th className="text-right">Monthly salary</Th>
                <Th className="text-center">Days</Th>
                <Th className="text-center">Unpaid</Th>
                <Th className="text-right">Salary earned</Th>
                <Th className="hidden text-right lg:table-cell">Extra pay</Th>
                <Th className="hidden text-right lg:table-cell">Deductions</Th>
                <Th className="text-right">Net pay</Th>
                <Th className="text-right">
                  <span className="sr-only">Actions</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {p.items.map((i) => (
                <tr key={i.employee_id} className="hover:bg-paper/60">
                  <Td>
                    <Link to={companyPath(company.id, `employees/${i.employee_id}`)} className="flex min-w-0 items-center gap-3">
                      <Avatar name={i.full_name} size="sm" />
                      <span className="min-w-0">
                        <span className="block max-w-48 truncate font-semibold text-ink hover:text-accent">{i.full_name}</span>
                        <span className="block max-w-48 truncate text-xs text-faint">{[i.employee_code, i.designation].filter(Boolean).join(" · ") || "—"}</span>
                      </span>
                    </Link>
                  </Td>
                  <Td className="text-right tabular-nums">{i.salary_missing ? <Badge tone="warn">Not set</Badge> : money(i.monthly_salary)}</Td>
                  <Td className="text-center tabular-nums">
                    <span title={`Employed ${i.employed_days} of ${i.days_in_month} days`} className={cn(i.employed_days < i.days_in_month && "font-semibold text-info")}>
                      {i.employed_days}/{i.days_in_month}
                    </span>
                    {i.unmarked_days > 0 && !finalized && <span className="block text-[11px] text-warn">{i.unmarked_days} not marked</span>}
                  </Td>
                  <Td className={cn("text-center tabular-nums", i.unpaid_days ? "font-semibold text-danger" : "text-faint")}>{days(i.unpaid_days)}</Td>
                  <Td className="text-right tabular-nums">{money(i.earned_salary)}</Td>
                  <Td className={cn("hidden text-right tabular-nums lg:table-cell", i.additions ? "text-ok" : "text-faint")}>{i.additions ? `+${money(i.additions)}` : "—"}</Td>
                  <Td className={cn("hidden text-right tabular-nums lg:table-cell", i.deductions ? "text-danger" : "text-faint")}>{i.deductions ? `−${money(i.deductions)}` : "—"}</Td>
                  <Td className={cn("text-right font-bold tabular-nums", i.net_pay < 0 && "text-danger")}>{money(i.net_pay)}</Td>
                  <Td className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setAdjusting(i.employee_id)} title={finalized ? "See extra pay and deductions" : "Add extra pay or deductions"}>
                        <SlidersHorizontal className="size-4" aria-hidden />
                        <span className="hidden 2xl:inline">{finalized ? "Lines" : "Adjust"}</span>
                      </Button>
                      <Link
                        to={companyPath(company.id, `payroll/${month}/payslips/${i.employee_id}`)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold text-muted hover:bg-paper hover:text-ink"
                      >
                        <FileText className="size-4" aria-hidden />
                        <span className="hidden 2xl:inline">Payslip</span>
                      </Link>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-paper/70 font-semibold">
                <Td>Total · {p.totals.employees}</Td>
                <Td className="text-right tabular-nums">{money(p.totals.salaries)}</Td>
                <Td />
                <Td />
                <Td className="text-right tabular-nums">{money(p.totals.earned)}</Td>
                <Td className="hidden text-right tabular-nums lg:table-cell">{money(p.totals.additions)}</Td>
                <Td className="hidden text-right tabular-nums lg:table-cell">{money(p.totals.deductions)}</Td>
                <Td className="text-right font-bold whitespace-nowrap tabular-nums">{money(p.totals.net, currency)}</Td>
                <Td />
              </tr>
            </tfoot>
          </Table>
        </div>
      )}

      <AdjustSheet
        item={adjusting ? (p?.items.find((i) => i.employee_id === adjusting) ?? null) : null}
        month={month}
        companyId={company.id}
        readOnly={finalized}
        adjustments={p?.adjustments ?? []}
        onClose={() => setAdjusting(null)}
      />
    </>
  );
}
