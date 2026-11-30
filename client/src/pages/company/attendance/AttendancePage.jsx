import { useState } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Lock, PencilLine, Users, Wallet } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { companyPath } from "@/lib/activeCompany";
import { currentMonth, monthLabel, todayIso } from "@/lib/attendance";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Segmented } from "@/components/ui/ListControls";
import { MonthPicker } from "@/components/ui/MonthPicker";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/States";
import { DayView } from "./DayView";
import { HolidaysSheet } from "./HolidaysSheet";
import { MonthView } from "./MonthView";
import { useAttendanceMonth } from "./useAttendance";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export default function AttendancePage() {
  const { company } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const [holidaysOpen, setHolidaysOpen] = useState(false);

  const view = params.get("view") === "month" ? "month" : "day";
  const date = DATE.test(params.get("date") || "") ? params.get("date") : todayIso();
  const month = view === "month" ? (MONTH.test(params.get("month") || "") ? params.get("month") : date.slice(0, 7)) : date.slice(0, 7);

  const go = (next) =>
    setParams(
      () => {
        const p = new URLSearchParams();
        if (next.view === "month") {
          p.set("view", "month");
          if (next.month && next.month !== currentMonth()) p.set("month", next.month);
        } else if (next.date && next.date !== todayIso()) p.set("date", next.date);
        return p;
      },
      { replace: true }
    );

  const { query, data, save } = useAttendanceMonth(company.id, month);
  const locked = Boolean(data?.locked);

  // A finalised month is locked. Unlocking reopens its payroll so the figures are worked out again.
  const qc = useQueryClient();
  const confirm = useConfirm();
  const unlock = useMutation({
    mutationFn: () => api.post(`/companies/${company.id}/payroll/${month}/reopen`),
    onSuccess: () => {
      toast.success(`${monthLabel(month)} unlocked. You can edit attendance now.`, {
        description: "Finalise payroll again when you're done.",
      });
    },
    onError: (err) => toast.error(err.message),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["attendance", company.id, month] });
      qc.invalidateQueries({ queryKey: ["payroll", company.id] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
  const onUnlock = async () => {
    const ok = await confirm({
      title: `Edit attendance for ${monthLabel(month)}?`,
      body: `Payroll for ${monthLabel(month)} is already finalised. To change attendance it is reopened: its saved payslips are set aside and pay is worked out again from the new attendance. Finalise payroll again when you're done.`,
      confirmLabel: "Unlock and edit",
    });
    if (ok) unlock.mutate();
  };

  return (
    <>
      <PageHeader
        title="Attendance"
        description={view === "day" ? "Mark who came in. Tap a status for each person, or mark everyone present at once." : "The whole month at a glance. Click any day to change it."}
        actions={
          <>
            <Segmented
              label="View"
              value={view}
              onChange={(v) => go(v === "month" ? { view: "month", month: date.slice(0, 7) } : { date: month === currentMonth() ? todayIso() : `${month}-01` })}
              options={[
                { value: "day", label: "Day" },
                { value: "month", label: "Month" },
              ]}
            />
            {view === "month" && <MonthPicker month={month} onChange={(m) => go({ view: "month", month: m })} />}
            <Button variant="secondary" onClick={() => setHolidaysOpen(true)}>
              <CalendarDays className="size-4" aria-hidden />
              Holidays
            </Button>
          </>
        }
      />

      {query.isPending ? (
        <PageLoader label="Loading attendance" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={query.refetch} />
      ) : (
        <div className="flex flex-col gap-4">
          {locked && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-paper px-4 py-3 text-sm">
              <Lock className="size-4 shrink-0 text-muted" aria-hidden />
              <span className="min-w-0 flex-1 text-muted">Payroll for {monthLabel(month)} is finalised, so its attendance is locked.</span>
              <Link to={`${companyPath(company.id, "payroll")}?month=${month}`} className="inline-flex items-center gap-1.5 font-semibold text-accent hover:underline">
                <Wallet className="size-4" aria-hidden />
                Payroll
              </Link>
              <Button size="sm" onClick={onUnlock} loading={unlock.isPending}>
                <PencilLine className="size-4" aria-hidden />
                Edit attendance
              </Button>
            </div>
          )}
          {!data.employees.length ? (
            <EmptyState icon={Users} title={`No employees in ${monthLabel(month)}`}>
              Attendance lists everyone who is active, on notice or left during the month. Add employees with a joining date first.
            </EmptyState>
          ) : view === "day" ? (
            <DayView company={company} data={data} date={date} onDate={(d) => go({ date: d })} save={save} locked={locked} />
          ) : (
            <MonthView company={company} data={data} save={save} locked={locked} onOpenDay={(d) => go({ date: d })} />
          )}
        </div>
      )}

      <HolidaysSheet open={holidaysOpen} onClose={() => setHolidaysOpen(false)} companyId={company.id} year={Number(month.slice(0, 4))} />
    </>
  );
}
