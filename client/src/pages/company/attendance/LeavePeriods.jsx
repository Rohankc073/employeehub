import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { STATUS, adDate, shiftDate } from "@/lib/attendance";
import { formatBs } from "@/lib/nepaliCalendar";
import { useConfirm } from "@/components/ui/ConfirmDialog";

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const dateOf = (date, cal) => (cal === "bs" ? formatBs(date) : adDate(date, "short"));

/** "26 Nov – 8 Dec 2026", or one date for a single day. */
export function leaveRange(p, cal = "ad") {
  if (p.from === p.to) return dateOf(p.from, cal);
  return `${dateOf(p.from, cal)} – ${dateOf(p.to, cal)}`;
}

/** Where a period stands against the office's today. */
export const leaveWhen = (p, today) => (p.to < today ? "past" : p.from > today ? "upcoming" : "now");

/** One person's (or everyone's) leave, grouped into periods, plus the office's today. */
export function useLeavePeriods(companyId, employeeId, { enabled = true } = {}) {
  return useQuery({
    queryKey: ["attendance-leave-periods", companyId, employeeId ?? "all"],
    queryFn: () => api.get(`/companies/${companyId}/attendance/leave/periods`, { query: employeeId ? { employee_id: employeeId } : {} }),
    select: (r) => r.data,
    enabled: Boolean(companyId) && enabled,
  });
}

export function invalidateLeave(qc, companyId) {
  for (const key of ["attendance", "attendance-leave", "attendance-leave-periods", "payroll", "stats"]) qc.invalidateQueries({ queryKey: [key, companyId] });
  qc.invalidateQueries({ queryKey: ["notifications"] });
}

const TAG = {
  now: { label: "On leave now", className: "bg-accent-soft text-accent" },
  upcoming: { label: "Upcoming", className: "bg-info-soft text-info" },
  past: { label: "Ended", className: "bg-paper text-muted" },
};

/**
 * The leave already on record for one person: what's on now, what's planned and the last
 * few that ended. Upcoming leave can be cancelled, leave in progress ended early, and any of
 * it loaded into the form above to change its dates or type.
 */
export function LeavePeriods({ companyId, employeeId, name, calendar = "ad", onChange }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const q = useLeavePeriods(companyId, employeeId);

  const cancel = useMutation({
    mutationFn: ({ from, to }) => api.post(`/companies/${companyId}/attendance/leave/cancel`, { employee_id: employeeId, from, to }),
    onSuccess: ({ data }, v) => {
      toast.success(v.early ? `${name}'s leave now ends today` : `${name}'s leave is cancelled`, {
        description: `${plural(data.cancelled, "day")} cleared${data.kept ? `, ${data.kept} kept in a finalised month` : ""}.`,
      });
      invalidateLeave(qc, companyId);
    },
    onError: (err) => toast.error(err.message),
  });

  if (q.isPending) return <p className="text-[0.8125rem] text-muted">Loading their leave…</p>;
  if (q.isError) return <p className="text-[0.8125rem] text-danger">{q.error.message}</p>;

  const { today, periods } = q.data;
  const rows = [
    ...periods.filter((p) => p.to >= today).sort((a, b) => (a.from < b.from ? -1 : 1)),
    ...periods.filter((p) => p.to < today).sort((a, b) => (a.to > b.to ? -1 : 1)).slice(0, 3),
  ];

  const onCancel = async (p, when) => {
    const early = when === "now";
    const from = early ? shiftDate(today, 1) : p.from;
    const ok = await confirm({
      title: early ? "End this leave today?" : "Cancel this leave?",
      body: early
        ? `${name} is back from tomorrow. The leave marked from ${dateOf(from, calendar)} to ${dateOf(p.to, calendar)} is cleared; the days already taken stay.`
        : `${STATUS[p.status].label}, ${leaveRange(p, calendar)}: those ${plural(p.days, "day")} go back to not marked.`,
      confirmLabel: early ? "End today" : "Cancel leave",
      cancelLabel: "Keep it",
      tone: "danger",
    });
    if (ok) cancel.mutate({ from, to: p.to, early });
  };

  return (
    <section aria-label={`${name}'s leave`}>
      <h3 className="mb-2 text-[0.8125rem] font-semibold text-ink/80">Leave on record</h3>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong px-4 py-3 text-[0.8125rem] text-muted">{name} has no leave on record in the last two months or ahead.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {rows.map((p) => {
            const when = leaveWhen(p, today);
            const s = STATUS[p.status];
            return (
              <li key={`${p.from}-${p.status}`} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3", when === "past" && "bg-paper/40")}>
                <span className={cn("size-2.5 shrink-0 rounded-full", s.dot)} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.84375rem] font-semibold text-ink">
                    {s.label}
                    <span className={cn("rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold", TAG[when].className)}>{TAG[when].label}</span>
                  </p>
                  <p className="mt-0.5 text-[0.78125rem] text-muted tabular-nums">
                    {leaveRange(p, calendar)} · {plural(p.days, "day")}
                    {when === "now" && ` · back ${dateOf(shiftDate(p.to, 1), calendar)}`}
                    {p.note ? ` · ${p.note}` : ""}
                  </p>
                </div>
                {when !== "past" && (
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onChange?.(p)}
                      className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-line-strong px-2.5 text-[0.78125rem] font-medium text-ink hover:bg-paper"
                    >
                      Change
                    </button>
                    {!(when === "now" && p.to === today) && (
                      <button
                        type="button"
                        disabled={cancel.isPending}
                        onClick={() => onCancel(p, when)}
                        className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-danger/30 px-2.5 text-[0.78125rem] font-medium text-danger hover:bg-danger-soft disabled:opacity-50"
                      >
                        {when === "now" ? "End today" : "Cancel"}
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
