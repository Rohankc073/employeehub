import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { amount, days, money, monthLabel } from "@/lib/attendance";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Field, Input } from "@/components/ui/Field";
import { Segmented } from "@/components/ui/ListControls";
import { Sheet } from "@/components/ui/Sheet";

const SUGGEST = {
  addition: ["Bonus", "Commission", "Overtime", "Allowance"],
  deduction: ["Salary advance", "Loan repayment", "Fine", "Traffic fine"],
};

function Row({ label, value, tone, strong }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4 py-1.5 text-sm", strong && "border-t border-line pt-3 text-[0.9375rem] font-bold")}>
      <span className={strong ? "text-ink" : "text-muted"}>{label}</span>
      <span className={cn("tabular-nums", tone)}>{value}</span>
    </div>
  );
}

/** One person's month: how the pay was worked out, plus extra pay and deductions. */
export function AdjustSheet({ item, month, calendar = "ad", companyId, readOnly, adjustments, onClose }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [form, setForm] = useState({ kind: "addition", label: "", amount: "" });
  const [errors, setErrors] = useState({});
  const open = Boolean(item);
  const key = ["payroll", companyId, month];

  useEffect(() => {
    if (open) {
      setForm({ kind: "addition", label: "", amount: "" });
      setErrors({});
    }
  }, [open, item?.employee_id]);

  const live = item;
  const lines = adjustments.filter((a) => a.employee_id === item?.employee_id);

  const add = useMutation({
    mutationFn: () => api.post(`/companies/${companyId}/payroll/${month}/adjustments`, { employee_id: item.employee_id, ...form }),
    onSuccess: () => {
      setForm((f) => ({ ...f, label: "", amount: "" }));
      setErrors({});
      return qc.invalidateQueries({ queryKey: key });
    },
    onError: (err) => (err.fields ? setErrors(err.fields) : toast.error(err.message)),
  });
  const remove = useMutation({
    mutationFn: (a) => api.delete(`/companies/${companyId}/payroll/${month}/adjustments/${a.id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
    onError: (err) => toast.error(err.message),
  });

  const onRemove = async (a) => {
    const ok = await confirm({ title: `Remove “${a.label}”?`, body: `${money(a.amount, live.currency)} comes off ${item.full_name}'s ${a.kind === "addition" ? "extra pay" : "deductions"}.`, confirmLabel: "Remove", tone: "danger" });
    if (ok) remove.mutate(a);
  };

  if (!item) return <Sheet open={false} onClose={onClose} />;
  const c = live.currency;
  const partMonth = live.employed_days < live.days_in_month;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={item.full_name}
      description={`Pay for ${monthLabel(month, calendar)}${readOnly ? " · finalised" : ""}`}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        <section className="rounded-xl border border-line bg-paper/50 px-4 py-3">
          <Row label="Monthly salary" value={money(live.monthly_salary, c)} />
          {partMonth && <Row label={`Employed ${live.employed_days} of ${live.days_in_month} days`} value={`× ${amount(live.day_rate, c)} a day`} tone="text-info" />}
          {live.unpaid_days > 0 && (
            <Row
              label={`Unpaid days: ${days(live.unpaid_days)} (${[
                live.absent_days && `${days(live.absent_days)} absent`,
                live.unpaid_leave_days && `${days(live.unpaid_leave_days)} unpaid leave`,
                live.half_days && `${days(live.half_days)} half days`,
              ]
                .filter(Boolean)
                .join(", ")})`}
              value={`−${amount(live.day_rate * live.unpaid_days, c)}`}
              tone="text-danger"
            />
          )}
          <Row label="Salary earned" value={money(live.earned_salary, c)} />
          <Row label="Extra pay" value={`+${amount(live.additions, c)}`} tone={live.additions ? "text-ok" : "text-faint"} />
          <Row label="Deductions" value={`−${amount(live.deductions, c)}`} tone={live.deductions ? "text-danger" : "text-faint"} />
          <Row label="Net pay" value={money(live.net_pay, c)} tone={live.net_pay < 0 ? "text-danger" : "text-accent"} strong />
        </section>

        <section>
          <h3 className="mb-3 text-sm font-semibold">Extra pay and deductions</h3>
          {lines.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line-strong px-4 py-5 text-sm text-muted">None this month.</p>
          ) : (
            <ul className="overflow-hidden rounded-lg border border-line">
              {lines.map((a) => (
                <li key={a.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
                  <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full", a.kind === "addition" ? "bg-ok-soft text-ok" : "bg-danger-soft text-danger")}>
                    {a.kind === "addition" ? <Plus className="size-4" aria-hidden /> : <Minus className="size-4" aria-hidden />}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{a.label}</span>
                  <span className={cn("text-sm font-semibold tabular-nums", a.kind === "addition" ? "text-ok" : "text-danger")}>
                    {a.kind === "addition" ? "+" : "−"}
                    {amount(a.amount, c)}
                  </span>
                  {!readOnly && (
                    <button type="button" onClick={() => onRemove(a)} className="cursor-pointer rounded-md p-1.5 text-faint hover:bg-danger-soft hover:text-danger" aria-label={`Remove ${a.label}`}>
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {!readOnly && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const errs = {};
              if (form.label.trim().length < 2) errs.label = "Say what it's for.";
              if (!(Number(form.amount) > 0)) errs.amount = "Enter an amount above 0.";
              setErrors(errs);
              if (!Object.keys(errs).length) add.mutate();
            }}
            noValidate
            className="flex flex-col gap-4 rounded-xl border border-line p-4"
          >
            <Segmented
              label="Type"
              value={form.kind}
              onChange={(kind) => setForm((f) => ({ ...f, kind }))}
              options={[
                { value: "addition", label: "Extra pay" },
                { value: "deduction", label: "Deduction" },
              ]}
            />
            <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
              <Field label="What for" required error={errors.label}>
                {(a) => <Input {...a} value={form.label} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} placeholder={SUGGEST[form.kind][0]} />}
              </Field>
              <Field label={`Amount (${c})`} required error={errors.amount}>
                {(a) => <Input {...a} type="number" inputMode="decimal" min="0" step="0.01" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} />}
              </Field>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SUGGEST[form.kind].map((s) => (
                <button key={s} type="button" onClick={() => setForm((f) => ({ ...f, label: s }))} className="cursor-pointer rounded-full border border-line-strong px-2.5 py-1 text-xs font-medium text-muted hover:border-accent hover:text-accent">
                  {s}
                </button>
              ))}
            </div>
            <div>
              <Button type="submit" size="sm" loading={add.isPending}>
                <Plus className="size-4" aria-hidden />
                Add {form.kind === "addition" ? "extra pay" : "deduction"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Sheet>
  );
}
