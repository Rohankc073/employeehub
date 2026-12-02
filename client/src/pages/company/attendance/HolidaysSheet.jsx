import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { dayLabel } from "@/lib/attendance";
import { formatBs, fromAd } from "@/lib/nepaliCalendar";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Field, Input } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { ErrorState, PageLoader } from "@/components/ui/States";

const shortAd = (date) => new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** "10 Oct" or "10 – 24 Oct"; Nepali offices "24 Ashwin – 8 Kartik". */
function rangeLabel(h, bs) {
  if (bs) return h.days > 1 ? `${formatBs(h.date, false)} – ${formatBs(h.end_date, false)}` : formatBs(h.date, false);
  if (h.days === 1) return shortAd(h.date);
  return h.date.slice(0, 7) === h.end_date.slice(0, 7) ? `${Number(h.date.slice(8))} – ${shortAd(h.end_date)}` : `${shortAd(h.date)} – ${shortAd(h.end_date)}`;
}
const adRange = (h) => (h.days > 1 ? `${shortAd(h.date)} – ${shortAd(h.end_date)}` : dayLabel(h.date));
const dayCount = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;

/**
 * Public holidays for the company: paid days off that nobody needs marking for. A holiday
 * can be one day or run over several (e.g. Dashain), and is listed and removed as one.
 * calendar "bs" (Nepal offices): years are Nepali years and dates show their Nepali date.
 */
export function HolidaysSheet({ open, onClose, companyId, year: startYear, calendar = "ad" }) {
  const bs = calendar === "bs";
  const yearOf = (date) => (bs ? (fromAd(date)?.year ?? startYear) : Number(date.slice(0, 4)));
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [year, setYear] = useState(startYear);
  const [form, setForm] = useState({ date: "", end_date: "", name: "" });
  const [errors, setErrors] = useState({});
  useEffect(() => {
    if (open) setYear(startYear);
  }, [open, startYear]);

  const list = useQuery({
    queryKey: ["holidays", companyId, year],
    queryFn: () => api.get(`/companies/${companyId}/holidays`, { query: { year } }),
    enabled: open,
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["holidays", companyId] });
    qc.invalidateQueries({ queryKey: ["attendance", companyId] });
    qc.invalidateQueries({ queryKey: ["payroll", companyId] });
  };

  const add = useMutation({
    mutationFn: () => api.post(`/companies/${companyId}/holidays`, form),
    onSuccess: ({ data }) => {
      toast.success(data.days > 1 ? `${data.name} added, ${data.days} days` : `${data.name} added`);
      setForm({ date: "", end_date: "", name: "" });
      setErrors({});
      if (yearOf(data.date) !== year) setYear(yearOf(data.date));
      refresh();
    },
    onError: (err) => {
      if (err.fields) setErrors(err.fields);
      else if (err.code === "CONFLICT" || err.code === "BAD_REQUEST") setErrors({ date: err.message });
      else toast.error(err.message);
    },
  });

  const remove = useMutation({
    mutationFn: (h) => api.delete(`/companies/${companyId}/holidays/${h.id}`),
    onSuccess: () => refresh(),
    onError: (err) => toast.error(err.message),
  });

  const onRemove = async (h) => {
    const ok = await confirm({
      title: `Remove ${h.name}?`,
      body:
        h.days > 1
          ? `All ${h.days} days (${rangeLabel(h, bs)}) become normal working days again.`
          : `${dayLabel(h.date, calendar)} becomes a normal working day again.`,
      confirmLabel: "Remove",
      tone: "danger",
    });
    if (ok) remove.mutate(h);
  };

  const rows = list.data?.data ?? [];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Holidays"
      description="Public and company holidays are paid days off. They show as PH in attendance and nobody needs marking."
      footer={
        <Button variant="secondary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const errs = {};
            if (!form.date) errs.date = "Pick the date.";
            else if (form.end_date && form.end_date < form.date) errs.end_date = "The last day must be on or after the first day.";
            if (form.name.trim().length < 2) errs.name = "Name the holiday.";
            setErrors(errs);
            if (!Object.keys(errs).length) add.mutate();
          }}
          noValidate
          className="flex flex-col gap-4 rounded-xl border border-line bg-paper/50 p-4"
        >
          <Field label="Name" required error={errors.name}>
            {(a) => <Input {...a} placeholder={bs ? "e.g. Dashain" : "e.g. Eid Al Fitr"} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From" required error={errors.date} hint={bs && form.date ? formatBs(form.date) || undefined : undefined}>
              {(a) => (
                <Input
                  {...a}
                  type="date"
                  value={form.date}
                  onChange={(e) => setForm((f) => ({ ...f, date: e.target.value, end_date: f.end_date && f.end_date < e.target.value ? "" : f.end_date }))}
                />
              )}
            </Field>
            <Field
              label="To"
              error={errors.end_date}
              hint={
                form.date && form.end_date && form.end_date >= form.date
                  ? `${bs ? `${formatBs(form.end_date)} · ` : ""}${dayCount(form.date, form.end_date)} ${dayCount(form.date, form.end_date) === 1 ? "day" : "days"}`
                  : "Leave empty for a one-day holiday"
              }
            >
              {(a) => <Input {...a} type="date" value={form.end_date} min={form.date || undefined} onChange={(e) => setForm((f) => ({ ...f, end_date: e.target.value }))} />}
            </Field>
          </div>
          <div>
            <Button type="submit" size="sm" loading={add.isPending}>
              <Plus className="size-4" aria-hidden />
              Add holiday
            </Button>
          </div>
        </form>

        <div>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Holidays in {year}{bs && " BS"}</h3>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => setYear((y) => y - 1)} aria-label="Previous year">
                {year - 1}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setYear((y) => y + 1)} aria-label="Next year">
                {year + 1}
              </Button>
            </div>
          </div>
          {list.isPending ? (
            <PageLoader label="Loading holidays" />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={list.refetch} />
          ) : rows.length === 0 ? (
            <p className="flex items-center gap-2 rounded-lg border border-dashed border-line-strong px-4 py-6 text-sm text-muted">
              <CalendarDays className="size-4 shrink-0 text-faint" aria-hidden />
              No holidays added for {year}{bs && " BS"} yet.
            </p>
          ) : (
            <ul className="overflow-hidden rounded-lg border border-line">
              {rows.map((h) => (
                <li key={h.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
                  {bs ? (
                    <span className="w-44 shrink-0 leading-tight tabular-nums">
                      <span className="block text-[0.8125rem] font-semibold text-ink">{rangeLabel(h, true)}</span>
                      <span className="block text-[0.75rem] text-muted">{adRange(h)}</span>
                    </span>
                  ) : (
                    <span className="w-36 shrink-0 text-[0.8125rem] font-medium text-muted tabular-nums">{h.days > 1 ? rangeLabel(h, false) : dayLabel(h.date)}</span>
                  )}
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{h.name}</span>
                  {h.days > 1 && <span className="shrink-0 rounded-full bg-[#f3eefe] px-2 py-0.5 text-[0.71875rem] font-semibold text-[#6d3fc0]">{h.days} days</span>}
                  <button
                    type="button"
                    onClick={() => onRemove(h)}
                    className="cursor-pointer rounded-md p-1.5 text-faint hover:bg-danger-soft hover:text-danger"
                    aria-label={`Remove ${h.name}`}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Sheet>
  );
}
