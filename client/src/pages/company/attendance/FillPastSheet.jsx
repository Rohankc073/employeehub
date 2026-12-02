import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck2, Info, Lock } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { formatBs } from "@/lib/nepaliCalendar";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { ErrorState, PageLoader } from "@/components/ui/States";

const shortDate = (date, cal) =>
  cal === "bs" ? formatBs(date) : new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * For days before the company started using the app: every working day nobody marked
 * becomes Present in one go. Weekly offs, holidays, days before someone joined and days
 * already marked are left as they are.
 */
export function FillPastSheet({ open, onClose, companyId, calendar = "ad" }) {
  const bs = calendar === "bs";
  const qc = useQueryClient();
  const [range, setRange] = useState(null); // null until the suggested range arrives

  useEffect(() => {
    if (!open) setRange(null);
  }, [open]);

  const preview = useQuery({
    queryKey: ["attendance-fill", companyId, range?.from ?? null, range?.to ?? null],
    queryFn: () => api.get(`/companies/${companyId}/attendance/fill`, { query: range?.from && range?.to ? range : {} }),
    select: (r) => r.data,
    enabled: open,
    placeholderData: keepPreviousData,
    retry: false,
  });

  // The first answer suggests the range: earliest joining date to yesterday.
  useEffect(() => {
    if (open && !range && preview.data) setRange({ from: preview.data.from, to: preview.data.to });
  }, [open, range, preview.data]);

  const fill = useMutation({
    mutationFn: () => api.post(`/companies/${companyId}/attendance/fill`, range),
    onSuccess: ({ data }) => {
      toast.success(data.filled ? `${plural(data.filled, "day")} marked present for ${plural(data.people, "person", "people")}` : "Nothing to fill", {
        description: data.filled ? "Change anyone who was absent or on leave in the Month view." : "Every working day in that range is already marked.",
      });
      qc.invalidateQueries({ queryKey: ["attendance", companyId] });
      qc.invalidateQueries({ queryKey: ["attendance-fill", companyId] });
      qc.invalidateQueries({ queryKey: ["payroll", companyId] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
      onClose();
    },
    onError: (err) => toast.error(err.message),
  });

  const p = preview.data;
  const set = (k) => (e) => setRange((r) => ({ ...r, [k]: e.target.value }));
  const invalid = !range?.from || !range?.to ? "Pick both days." : range.from > range.to ? "The first day must be on or before the last day." : null;
  const busy = preview.isFetching;
  const days = !invalid && p ? p.days : 0;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Fill past days"
      description="Started using EmployeeHub after people joined? Mark every unmarked working day in a range as present in one go."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => fill.mutate()} loading={fill.isPending} disabled={Boolean(invalid) || preview.isError || busy || !days}>
            <CalendarCheck2 className="size-4" aria-hidden />
            {days ? `Mark ${plural(days, "day")} present` : "Mark present"}
          </Button>
        </>
      }
    >
      {!range && preview.isPending ? (
        <PageLoader label="Working out the days" />
      ) : !range && preview.isError ? (
        <ErrorState error={preview.error} onRetry={preview.refetch} />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From" required hint={bs && range?.from ? formatBs(range.from) || undefined : undefined}>
              {(a) => <Input {...a} type="date" value={range?.from ?? ""} max={range?.to} onChange={set("from")} />}
            </Field>
            <Field label="To" required hint={bs && range?.to ? formatBs(range.to) || undefined : undefined}>
              {(a) => <Input {...a} type="date" value={range?.to ?? ""} min={range?.from} onChange={set("to")} />}
            </Field>
          </div>

          <div className="rounded-xl border border-line bg-paper/50 p-4" aria-live="polite">
            {invalid ? (
              <p className="text-sm text-danger">{invalid}</p>
            ) : preview.isError ? (
              <p className="text-sm text-danger">{preview.error.message}</p>
            ) : p ? (
              <div className={busy ? "opacity-60 transition-opacity" : "transition-opacity"}>
                <p className="text-2xl font-bold tabular-nums">{plural(p.days, "day")}</p>
                <p className="mt-0.5 text-sm text-muted">
                  {p.days
                    ? `for ${plural(p.people, "person", "people")} will be marked present, ${shortDate(p.from, calendar)} to ${shortDate(p.to, calendar)}.`
                    : `Every working day from ${shortDate(p.from, calendar)} to ${shortDate(p.to, calendar)} is already marked.`}
                </p>
                {p.skipped.days > 0 && (
                  <p className="mt-3 flex items-start gap-2 text-[0.8125rem] text-muted">
                    <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    <span>
                      {plural(p.skipped.days, "day")} in {p.skipped.months.join(", ")} {p.skipped.months.length === 1 ? "stays" : "stay"} as they are: payroll for{" "}
                      {p.skipped.months.length === 1 ? "that month is" : "those months is"} finalised.
                    </span>
                  </p>
                )}
              </div>
            ) : null}
          </div>

          <ul className="flex flex-col gap-2 text-[0.8125rem] text-muted">
            <li className="flex gap-2">
              <Info className="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden />
              <span>Only days nobody marked are filled. Weekly offs, holidays and days before someone joined are skipped.</span>
            </li>
            <li className="flex gap-2">
              <Info className="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden />
              <span>If someone was absent or on leave, change those days afterwards in the Month view. Pay for those months is worked out from the new attendance.</span>
            </li>
          </ul>
        </div>
      )}
    </Sheet>
  );
}
