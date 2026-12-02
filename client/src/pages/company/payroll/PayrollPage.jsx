import { useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CalendarDays, CheckCircle2, Clock, Download, FileText, Lock, LockOpen, SlidersHorizontal, Wallet } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { downloadFile } from "@/lib/download";
import { cn } from "@/lib/cn";
import { companyPath } from "@/lib/activeCompany";
import { adDate, amount, calendarOf, days, money, monthLabel, monthStart, todayIso, useMonthParam } from "@/lib/attendance";
import { formatBs } from "@/lib/nepaliCalendar";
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
      <p className="text-[0.75rem] font-medium text-muted">{label}</p>
      <p className={cn("mt-1 text-lg font-bold tracking-tight tabular-nums", tone)}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-faint">{hint}</p>}
    </div>
  );
}

export default function PayrollPage() {
  const { company } = useOutletContext();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const cal = calendarOf(company); // Nepal offices pay by Nepali month
  const [month, setMonth] = useMonthParam(cal);
  const label = (m) => monthLabel(m, cal);
  const [adjusting, setAdjusting] = useState(null);
  const key = ["payroll", company.id, month];
  const base = `/companies/${company.id}/payroll/${month}`;

  const query = useQuery({ queryKey: key, queryFn: () => api.get(base) });
  const p = query.data?.data;
  const finalized = p?.status === "finalized";
  // Money is totalled per currency (AED and INR are never added together).
  const byCurrency = p?.totals.by_currency ?? [];
  const mixed = byCurrency.length > 1;
  const perCurrency = (field, sign = "") =>
    byCurrency.map((t) => (
      <span key={t.currency} className="block whitespace-nowrap">
        {sign}
        {money(t[field], t.currency)}
      </span>
    ));
  // Row amounts show their currency only when the month has more than one.
  const rowMoney = (v, c) => (mixed ? money(v, c) : amount(v, c));
  const notStarted = monthStart(month, cal) > todayIso();
  // A month can be finalised from its last day (the server decides, in the office's time zone).
  const finalizeBlock = !p || p.can_finalize ? null : notStarted ? "This month hasn't started yet" : `You can finalise from ${p.finalize_from}, the last day of the month`;

  const onDone = (data) => {
    qc.setQueryData(key, data);
    qc.invalidateQueries({ queryKey: ["attendance", company.id, month] });
  };
  const finalize = useMutation({
    mutationFn: () => api.post(`${base}/finalize`),
    onSuccess: (data) => {
      onDone(data);
      toast.success(`Payroll for ${label(month)} finalised`);
    },
    onError: (err) => toast.error(err.message),
  });
  const reopen = useMutation({
    mutationFn: () => api.post(`${base}/reopen`),
    onSuccess: (data) => {
      onDone(data);
      toast.success(`${label(month)} reopened`);
    },
    onError: (err) => toast.error(err.message),
  });

  // The PDF takes a second or two to make, so the button shows it's working.
  const pdf = useMutation({
    mutationFn: () => downloadFile(`${base}/export.pdf`, `Payroll_${month}.pdf`),
    onError: (err) => toast.error(err.message),
  });

  const onFinalize = async () => {
    const t = p.totals;
    const warnings = [];
    if (t.unmarked_days) warnings.push(`${t.unmarked_days} working ${t.unmarked_days === 1 ? "day isn't" : "days aren't"} marked and will be paid as present.`);
    if (t.missing_salary.length) warnings.push(`No salary on file for ${t.missing_salary.join(", ")}; they'll be paid 0.`);
    const ok = await confirm({
      title: `Finalise payroll for ${label(month)}?`,
      body: (
        <>
          <span className="block">
            Net pay of <strong className="text-ink">{t.by_currency.map((x) => money(x.net, x.currency)).join(" + ")}</strong> for {t.employees} {t.employees === 1 ? "person" : "people"} will be saved, and attendance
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
      title: `Reopen ${label(month)}?`,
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
        description={
          cal === "bs"
            ? "Pay is worked out by Nepali month from each person's monthly salary and attendance. An unpaid day costs salary ÷ the days in that month."
            : "Pay is worked out from each person's monthly salary and attendance. Unpaid days cost salary ÷ 30 each."
        }
        actions={
          <>
            <MonthPicker month={month} calendar={cal} onChange={setMonth} />
            {p && p.items.length > 0 && (
              <Button variant="secondary" onClick={() => (window.location.href = `/api${base}/export.xlsx`)} title="Download this month as an Excel sheet">
                <Download className="size-4" aria-hidden />
                Excel
              </Button>
            )}
            {p && p.items.length > 0 && (
              <Button variant="secondary" onClick={() => pdf.mutate()} loading={pdf.isPending} title="Download this month as a PDF report to print or share">
                <FileText className="size-4" aria-hidden />
                PDF
              </Button>
            )}
            {p && p.items.length > 0 && !finalized && (
              <Button onClick={onFinalize} loading={finalize.isPending} disabled={Boolean(finalizeBlock)} title={finalizeBlock ?? undefined}>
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
        <EmptyState icon={Wallet} title={`Nobody to pay in ${label(month)}`}>
          Payroll includes everyone who is active, on notice or left during the month.
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-5">
          {p.calendar === "bs" && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-muted">
              <CalendarDays className="size-4 shrink-0 text-faint" aria-hidden />
              <span>
                <span className="font-semibold text-ink">{p.label}</span> runs {adDate(p.start, "short")} – {adDate(p.end, "short")} ({p.rate_days} days)
              </span>
              {p.pay_date && (
                <span>
                  · Salary paid on <span className="font-semibold text-ink">{formatBs(p.pay_date)}</span> ({adDate(p.pay_date, "short")})
                </span>
              )}
            </p>
          )}
          {p.in_progress && (
            <div className="flex items-start gap-3 rounded-xl border border-info/20 bg-info-soft px-4 py-3 text-sm text-ink">
              <Clock className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
              <span>
                <span className="font-semibold">{p.label} is still running</span> (day {p.day_of_month} of {p.days_in_month}). Days and pay here are for the days
                so far and grow as the month goes on. You can finalise from {p.finalize_from}.
              </span>
            </div>
          )}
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
                      {p.totals.unmarked_days} working {p.totals.unmarked_days === 1 ? "day" : "days"}{p.in_progress ? " so far" : ""} {p.totals.unmarked_days === 1 ? "isn't" : "aren't"} marked. They count as present.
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
            <Stat label="People" value={p.totals.employees} hint={finalized ? "Finalised" : p.in_progress ? "Month in progress" : "Open month"} />
            <Stat label="Monthly salaries" value={perCurrency("salaries")} />
            <Stat label="Taken off for unpaid days" value={perCurrency("absence_deductions")} tone={p.totals.absence_deductions ? "text-danger" : undefined} hint="Incl. part months" />
            <Stat
              label="Extra pay − deductions"
              value={byCurrency.map((t) => (
                <span key={t.currency} className="block whitespace-nowrap">
                  {money(t.additions - t.deductions, t.currency)}
                </span>
              ))}
            />
            <Stat
              label={p.in_progress ? "Net pay so far" : "Net pay"}
              value={perCurrency("net")}
              tone="text-accent"
              className="col-span-2 md:col-span-1"
              hint={p.in_progress && p.totals.still_to_come > 0 ? `+ ${byCurrency.map((t) => money(t.still_to_come, t.currency)).join(", ")} for the days still to come` : undefined}
            />
          </div>

          {/* Phones: one card per person, net pay in plain sight. */}
          <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-card md:hidden">
            {p.items.map((i) => (
              <li key={i.employee_id} className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <Link to={companyPath(company.id, `employees/${i.employee_id}`)} className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar name={i.full_name} size="sm" />
                    <span className="min-w-0">
                      <span className="block truncate text-[0.875rem] font-semibold text-ink">{i.full_name}</span>
                      <span className="block truncate text-xs text-faint">{[i.employee_code, i.designation].filter(Boolean).join(" · ") || "—"}</span>
                    </span>
                  </Link>
                  <span className="shrink-0 text-right">
                    <span className={cn("block text-[0.9375rem] font-bold tabular-nums", i.net_pay < 0 && "text-danger")}>{money(i.net_pay, i.currency)}</span>
                    <span className="block text-[0.6875rem] text-faint">{p.in_progress ? "net so far" : "net pay"}</span>
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 pl-10 text-xs text-muted">
                  <span className="tabular-nums">
                    {i.days_so_far ?? i.employed_days}/{i.days_in_month} days
                  </span>
                  {i.unpaid_days > 0 && <span className="font-semibold text-danger tabular-nums">{days(i.unpaid_days)} unpaid</span>}
                  {i.unmarked_days > 0 && !finalized && <span className="text-warn">{i.unmarked_days} not marked</span>}
                  {i.salary_missing && <Badge tone="warn">Salary not set</Badge>}
                  <span className="ml-auto flex gap-1">
                    <button
                      type="button"
                      onClick={() => setAdjusting(i.employee_id)}
                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-line-strong px-2.5 text-[0.78125rem] font-semibold text-ink"
                    >
                      <SlidersHorizontal className="size-3.5" aria-hidden />
                      {finalized ? "Lines" : "Adjust"}
                    </button>
                    <Link
                      to={companyPath(company.id, `payroll/${month}/payslips/${i.employee_id}`)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-line-strong px-2.5 text-[0.78125rem] font-semibold text-ink"
                    >
                      <FileText className="size-3.5" aria-hidden />
                      Payslip
                    </Link>
                  </span>
                </div>
              </li>
            ))}
            {byCurrency.map((t) => (
              <li key={t.currency} className="flex items-center justify-between bg-paper/70 px-4 py-2.5 text-[0.84375rem] font-semibold">
                <span>
                  Total{mixed ? ` ${t.currency}` : ""} · {t.employees}
                </span>
                <span className="tabular-nums">{money(t.net, t.currency)}</span>
              </li>
            ))}
          </ul>

          <div className="hidden md:block">
          <Table>
            <thead>
              <tr>
                <Th>Employee</Th>
                <Th className="text-right">Monthly salary</Th>
                <Th className="text-center">Days</Th>
                <Th className="text-center">Unpaid</Th>
                <Th className="text-right">{p.in_progress ? "Earned so far" : "Salary earned"}</Th>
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
                  <Td className="text-right tabular-nums">{i.salary_missing ? <Badge tone="warn">Not set</Badge> : rowMoney(i.monthly_salary, i.currency)}</Td>
                  <Td className="text-center tabular-nums">
                    <span
                      title={i.upcoming_days ? `${i.days_so_far} of ${i.days_in_month} days so far, ${i.upcoming_days} still to come` : `Employed ${i.employed_days} of ${i.days_in_month} days`}
                      className={cn(i.employed_days < i.days_in_month && "font-semibold text-info")}
                    >
                      {i.days_so_far ?? i.employed_days}/{i.days_in_month}
                    </span>
                    {i.unmarked_days > 0 && !finalized ? (
                      <span className="block text-[0.6875rem] text-warn">{i.unmarked_days} not marked</span>
                    ) : (
                      i.upcoming_days > 0 && <span className="block text-[0.6875rem] text-faint">{i.upcoming_days} to come</span>
                    )}
                  </Td>
                  <Td className={cn("text-center tabular-nums", i.unpaid_days ? "font-semibold text-danger" : "text-faint")}>{days(i.unpaid_days)}</Td>
                  <Td className="text-right tabular-nums">{rowMoney(i.earned_salary, i.currency)}</Td>
                  <Td className={cn("hidden text-right tabular-nums lg:table-cell", i.additions ? "text-ok" : "text-faint")}>{i.additions ? `+${amount(i.additions, i.currency)}` : "—"}</Td>
                  <Td className={cn("hidden text-right tabular-nums lg:table-cell", i.deductions ? "text-danger" : "text-faint")}>{i.deductions ? `−${amount(i.deductions, i.currency)}` : "—"}</Td>
                  <Td className={cn("text-right font-bold tabular-nums", i.net_pay < 0 && "text-danger")}>{rowMoney(i.net_pay, i.currency)}</Td>
                  <Td className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setAdjusting(i.employee_id)} title={finalized ? "See extra pay and deductions" : "Add extra pay or deductions"}>
                        <SlidersHorizontal className="size-4" aria-hidden />
                        <span className="hidden 2xl:inline">{finalized ? "Lines" : "Adjust"}</span>
                      </Button>
                      <Link
                        to={companyPath(company.id, `payroll/${month}/payslips/${i.employee_id}`)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[0.8125rem] font-semibold text-muted hover:bg-paper hover:text-ink"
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
              {byCurrency.map((t) => (
                <tr key={t.currency} className="bg-paper/70 font-semibold">
                  <Td>
                    Total{mixed ? ` ${t.currency}` : ""} · {t.employees}
                  </Td>
                  <Td className="text-right whitespace-nowrap tabular-nums">{rowMoney(t.salaries, t.currency)}</Td>
                  <Td />
                  <Td />
                  <Td className="text-right whitespace-nowrap tabular-nums">{rowMoney(t.earned, t.currency)}</Td>
                  <Td className="hidden text-right tabular-nums lg:table-cell">{amount(t.additions, t.currency)}</Td>
                  <Td className="hidden text-right tabular-nums lg:table-cell">{amount(t.deductions, t.currency)}</Td>
                  <Td className="text-right font-bold whitespace-nowrap tabular-nums">{money(t.net, t.currency)}</Td>
                  <Td />
                </tr>
              ))}
            </tfoot>
          </Table>
          </div>
        </div>
      )}

      <AdjustSheet
        item={adjusting ? (p?.items.find((i) => i.employee_id === adjusting) ?? null) : null}
        month={month}
        calendar={cal}
        companyId={company.id}
        readOnly={finalized}
        adjustments={p?.adjustments ?? []}
        onClose={() => setAdjusting(null)}
      />
    </>
  );
}
