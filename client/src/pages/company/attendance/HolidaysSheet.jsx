import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { dayLabel } from "@/lib/attendance";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Field, Input } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { ErrorState, PageLoader } from "@/components/ui/States";

/** Public holidays for the company: paid days off that nobody needs marking for. */
export function HolidaysSheet({ open, onClose, companyId, year: startYear }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [year, setYear] = useState(startYear);
  const [form, setForm] = useState({ date: "", name: "" });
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
      toast.success(`${data.name} added`);
      setForm({ date: "", name: "" });
      setErrors({});
      if (Number(data.date.slice(0, 4)) !== year) setYear(Number(data.date.slice(0, 4)));
      refresh();
    },
    onError: (err) => {
      if (err.fields) setErrors(err.fields);
      else if (err.code === "CONFLICT") setErrors({ date: err.message });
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
      body: `${dayLabel(h.date)} becomes a normal working day again.`,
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
            if (form.name.trim().length < 2) errs.name = "Name the holiday.";
            setErrors(errs);
            if (!Object.keys(errs).length) add.mutate();
          }}
          noValidate
          className="flex flex-col gap-4 rounded-xl border border-line bg-paper/50 p-4"
        >
          <div className="grid gap-4 sm:grid-cols-[11rem_1fr]">
            <Field label="Date" required error={errors.date}>
              {(a) => <Input {...a} type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} />}
            </Field>
            <Field label="Name" required error={errors.name}>
              {(a) => <Input {...a} placeholder="e.g. Eid Al Fitr" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />}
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
            <h3 className="text-sm font-semibold">Holidays in {year}</h3>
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
              No holidays added for {year} yet.
            </p>
          ) : (
            <ul className="overflow-hidden rounded-lg border border-line">
              {rows.map((h) => (
                <li key={h.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
                  <span className="w-28 shrink-0 text-[13px] font-medium text-muted tabular-nums">{dayLabel(h.date)}</span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{h.name}</span>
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
