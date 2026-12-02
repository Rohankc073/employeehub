import { useState } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck2, CalendarDays, CalendarRange, Lock, PencilLine, Users, Wallet } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { companyPath } from "@/lib/activeCompany";
import { calendarOf, currentMonth, monthLabel, monthOfDate, monthStart, todayIso } from "@/lib/attendance";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Segmented } from "@/components/ui/ListControls";
import { MonthPicker } from "@/components/ui/MonthPicker";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/States";
import { DayView } from "./DayView";
import { FillPastSheet } from "./FillPastSheet";
import { HolidaysSheet } from "./HolidaysSheet";
import { LeaveSheet } from "./LeaveSheet";
import { MonthView } from "./MonthView";
import { useAttendanceMonth } from "./useAttendance";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export default function AttendancePage() {
  const { company } = useOutletContext();
  const [params, setParams] = useSearchParams();
  // ?holidays=1 (from the dashboard) opens the holiday list.
  const [holidaysOpen, setHolidaysOpenState] = useState(() => params.get("holidays") === "1");
  const setHolidaysOpen = (on) => {
    setHolidaysOpenState(on);
    if (!on && params.has("holidays"))
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          p.delete("holidays");
          return p;
        },
        { replace: true }
      );
  };
  const [leaveOpen, setLeaveOpen] = useState(false);
  // ?fill=1 (from the "earlier days not marked" reminder) opens Fill past days.
  const fillOpen = params.get("fill") === "1";
  const setFillOpen = (on) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (on) p.set("fill", "1");
        else p.delete("fill");
        return p;
      },
      { replace: true }
    );
  const cal = calendarOf(company); // Nepal offices work in Nepali months
  const label = (m) => monthLabel(m, cal);

  const view = params.get("view") === "month" ? "month" : "day";
  const date = DATE.test(params.get("date") || "") ? params.get("date") : todayIso();
  const month = view === "month" && MONTH.test(params.get("month") || "") ? params.get("month") : monthOfDate(date, cal);

  const go = (next) =>
    setParams(
      () => {
        const p = new URLSearchParams();
        if (next.view === "month") {
          p.set("view", "month");
          if (next.month && next.month !== currentMonth(cal)) p.set("month", next.month);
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
      toast.success(`${label(month)} unlocked. You can edit attendance now.`, {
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
      title: `Edit attendance for ${label(month)}?`,
      body: `Payroll for ${label(month)} is already finalised. To change attendance it is reopened: its saved payslips are set aside and pay is worked out again from the new attendance. Finalise payroll again when you're done.`,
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
              onChange={(v) => go(v === "month" ? { view: "month", month: monthOfDate(date, cal) } : { date: month === currentMonth(cal) ? todayIso() : monthStart(month, cal) })}
              options={[
                { value: "day", label: "Day" },
                { value: "month", label: "Month" },
              ]}
            />
            {view === "month" && <MonthPicker month={month} calendar={cal} onChange={(m) => go({ view: "month", month: m })} />}
            <Button variant="secondary" onClick={() => setFillOpen(true)}>
              <CalendarCheck2 className="size-4" aria-hidden />
              Fill past days
            </Button>
            <Button variant="secondary" onClick={() => setLeaveOpen(true)}>
              <CalendarRange className="size-4" aria-hidden />
              Leave
            </Button>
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
              <span className="min-w-0 flex-1 text-muted">Payroll for {label(month)} is finalised, so its attendance is locked.</span>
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
            <EmptyState icon={Users} title={`No employees in ${label(month)}`}>
              Attendance lists everyone who is active, on notice or left during the month. Add employees with a joining date first.
            </EmptyState>
          ) : view === "day" ? (
            <DayView company={company} data={data} date={date} onDate={(d) => go({ date: d })} save={save} locked={locked} />
          ) : (
            <MonthView company={company} data={data} save={save} locked={locked} onOpenDay={(d) => go({ date: d })} />
          )}
        </div>
      )}

      <FillPastSheet open={fillOpen} onClose={() => setFillOpen(false)} companyId={company.id} calendar={cal} />
      <LeaveSheet open={leaveOpen} onClose={() => setLeaveOpen(false)} companyId={company.id} calendar={cal} />
      <HolidaysSheet open={holidaysOpen} onClose={() => setHolidaysOpen(false)} companyId={company.id} calendar={cal} year={Number(month.slice(0, 4))} />
    </>
  );
}
