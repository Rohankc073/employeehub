import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarRange, Info, Lock, PencilLine } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatBs } from "@/lib/nepaliCalendar";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { EmployeePicker } from "../EmployeePicker";
import { LeavePeriods, invalidateLeave, leaveRange } from "./LeavePeriods";

// No leave type is picked for HR: a long break can be paid or unpaid, so they choose each time.
const TYPES = [
  { value: "paid_leave", label: "Paid leave", pay: "Full pay", dot: "bg-ok" },
  { value: "sick_leave", label: "Sick leave", pay: "Full pay", dot: "bg-info" },
  { value: "unpaid_leave", label: "Unpaid leave", pay: "No pay, Sundays and holidays in it too", dot: "bg-danger" },
];
const LABEL = Object.fromEntries(TYPES.map((t) => [t.value, t.label]));
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const shortDate = (date, cal) =>
  cal === "bs" ? formatBs(date) : new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const EMPTY = { from: "", to: "", status: null, note: "" };
const dayBefore = (d) => new Date(Date.parse(`${d}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
const dayAfter = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);

/**
 * One person away for a while: every working day from–to gets the chosen leave. Their
 * weekly offs and company holidays stay as they are. `employee` fixes the person (from
 * their profile); otherwise HR picks them.
 */
export function LeaveSheet({ open, onClose, companyId, calendar = "ad", employee = null }) {
  const bs = calendar === "bs";
  const qc = useQueryClient();
  const [person, setPerson] = useState(employee);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  // The leave being changed (from "Leave on record"): days it had outside the new dates are cleared.
  const [editing, setEditing] = useState(null);

  // Start fresh each time it opens (keyed on the person's id: the object changes every render).
  const fixedId = employee?.id ?? null;
  useEffect(() => {
    if (open) {
      setPerson(employee ? { id: employee.id, full_name: employee.full_name } : null);
      setForm(EMPTY);
      setErrors({});
      setEditing(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fixedId]);

  const ready = Boolean(person && form.from && form.to && form.from <= form.to);
  const preview = useQuery({
    queryKey: ["attendance-leave", companyId, person?.id, form.from, form.to, form.status],
    queryFn: () =>
      api.get(`/companies/${companyId}/attendance/leave`, { query: { employee_id: person.id, from: form.from, to: form.to, ...(form.status ? { status: form.status } : {}) } }),
    select: (r) => r.data,
    enabled: open && ready,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const save = useMutation({
    mutationFn: async () => {
      const res = await api.post(`/companies/${companyId}/attendance/leave`, { employee_id: person.id, ...form });
      if (editing) {
        const leftovers = [
          editing.from < form.from && { from: editing.from, to: editing.to < form.from ? editing.to : dayBefore(form.from) },
          editing.to > form.to && { from: editing.from > form.to ? editing.from : dayAfter(form.to), to: editing.to },
        ].filter(Boolean);
        for (const r of leftovers) await api.post(`/companies/${companyId}/attendance/leave/cancel`, { employee_id: person.id, ...r }).catch(() => {});
      }
      return res;
    },
    onSuccess: ({ data }) => {
      toast.success(`${data.name}: ${plural(data.days + data.already, "day")} of ${LABEL[data.status].toLowerCase()}`, {
        description: `${shortDate(data.from, calendar)} to ${shortDate(data.to, calendar)}`,
      });
      invalidateLeave(qc, companyId);
      onClose();
    },
    onError: (err) => {
      if (err.fields) setErrors(err.fields);
      else toast.error(err.message);
    },
  });

  const submit = () => {
    const errs = {};
    if (!person) errs.employee_id = "Pick the person.";
    if (!form.from) errs.from = "Pick the first day.";
    if (!form.to) errs.to = "Pick the last day.";
    else if (form.from && form.to < form.from) errs.to = "The last day must be on or after the first day.";
    if (!form.status) errs.status = "Choose paid, sick or unpaid leave.";
    setErrors(errs);
    if (!Object.keys(errs).length) save.mutate();
  };

  const set = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const p = ready && !preview.isError ? preview.data : null;
  const days = p ? p.days : 0;
  const typeName = form.status ? LABEL[form.status].toLowerCase() : "leave";

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={employee ? `Leave for ${employee.full_name}` : "Leave for a period"}
      description="Someone away for a while? Mark every working day between two dates as leave in one go."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={save.isPending} disabled={Boolean(p) && !days && !editing}>
            <CalendarRange className="size-4" aria-hidden />
            {editing ? "Save changes" : days ? `Mark ${plural(days, "day")} as ${typeName}` : "Mark leave"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {!employee && (
          <Field label="Person" required error={errors.employee_id}>
            {() => (
              <EmployeePicker
                companyId={companyId}
                value={person?.id ?? null}
                valueLabel={person?.full_name}
                invalid={Boolean(errors.employee_id)}
                onChange={(id, name) => {
                  setPerson(id ? { id, full_name: name } : null);
                  setEditing(null);
                  setErrors((e) => ({ ...e, employee_id: undefined }));
                }}
              />
            )}
          </Field>
        )}

        {person && (
          <LeavePeriods
            companyId={companyId}
            employeeId={person.id}
            name={person.full_name}
            calendar={calendar}
            onChange={(p) => {
              setEditing(p);
              setForm({ from: p.from, to: p.to, status: p.status, note: p.note ?? "" });
              setErrors({});
            }}
          />
        )}

        {editing && (
          <div className="flex items-start gap-2.5 rounded-xl border border-accent/30 bg-accent-soft/60 px-3.5 py-2.5 text-[0.8125rem]">
            <PencilLine className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <p className="min-w-0 flex-1 text-ink">
              Changing the leave of {leaveRange(editing, calendar)}. Change the dates or type below; days left out of the new dates go back to not marked.
            </p>
            <button
              type="button"
              className="shrink-0 cursor-pointer text-[0.78125rem] font-semibold text-accent hover:underline"
              onClick={() => {
                setEditing(null);
                setForm(EMPTY);
              }}
            >
              Start over
            </button>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="From" required error={errors.from} hint={bs && form.from ? formatBs(form.from) || undefined : undefined}>
            {(a) => <Input {...a} type="date" value={form.from} onChange={(e) => set("from", e.target.value)} />}
          </Field>
          <Field label="To" required error={errors.to} hint={bs && form.to ? formatBs(form.to) || undefined : undefined}>
            {(a) => <Input {...a} type="date" value={form.to} min={form.from || undefined} onChange={(e) => set("to", e.target.value)} />}
          </Field>
        </div>

        <fieldset>
          <legend className="mb-1.5 text-[0.8125rem] font-semibold text-ink/80">
            Type of leave<span className="text-danger"> *</span>
          </legend>
          <div role="radiogroup" aria-describedby={errors.status ? "leave-type-error" : undefined} className="grid gap-2 sm:grid-cols-3">
            {TYPES.map((t) => {
              const on = form.status === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => set("status", t.value)}
                  className={cn(
                    "flex cursor-pointer flex-col items-start gap-0.5 rounded-xl border px-3 py-2.5 text-left transition-colors",
                    on ? "border-accent bg-accent-soft ring-2 ring-accent/20" : errors.status ? "border-danger" : "border-line-strong hover:border-accent/50 hover:bg-paper"
                  )}
                >
                  <span className="flex items-center gap-2 text-[0.84375rem] font-semibold text-ink">
                    <span className={cn("size-2 rounded-full", t.dot)} aria-hidden />
                    {t.label}
                  </span>
                  <span className="text-[0.75rem] text-muted">{t.pay}</span>
                </button>
              );
            })}
          </div>
          {errors.status && (
            <p id="leave-type-error" className="mt-1.5 text-[0.8125rem] text-danger">
              {errors.status}
            </p>
          )}
        </fieldset>

        <Field label="Note" hint="Optional, e.g. annual leave or family visit. Shown on each day in attendance.">
          {(a) => <Input {...a} maxLength={255} value={form.note} onChange={(e) => set("note", e.target.value)} />}
        </Field>

        {ready && (
          <div className="rounded-xl border border-line bg-paper/50 p-4" aria-live="polite">
            {preview.isError ? (
              <p className="text-sm text-danger">{preview.error.message}</p>
            ) : p ? (
              <div className={preview.isFetching ? "opacity-60 transition-opacity" : "transition-opacity"}>
                <p className="text-2xl font-bold tabular-nums">{plural(p.days, p.off_unpaid ? "day" : "working day")}</p>
                <p className="mt-0.5 text-sm text-muted">
                  {p.days
                    ? `for ${p.name} will be marked as ${typeName}, ${shortDate(p.from, calendar)} to ${shortDate(p.to, calendar)}.`
                    : p.already
                      ? `All of ${p.name}'s working days in that range are already ${typeName}.`
                      : `${p.name} has no working days to mark between those dates.`}
                </p>
                <ul className="mt-3 flex flex-col gap-1.5 text-[0.8125rem] text-muted">
                  {p.off_unpaid > 0 && (
                    <li className="flex gap-2">
                      <Info className="mt-0.5 size-3.5 shrink-0 text-danger" aria-hidden />
                      <span>
                        Includes {plural(p.off_unpaid, "weekly off or holiday", "weekly offs and holidays")} in between: inside unpaid leave they're unpaid too.
                      </span>
                    </li>
                  )}
                  {p.restored > 0 && (
                    <li className="flex gap-2">
                      <Info className="mt-0.5 size-3.5 shrink-0 text-ok" aria-hidden />
                      <span>{plural(p.restored, "weekly off or holiday", "weekly offs and holidays")} marked unpaid before become paid days off again.</span>
                    </li>
                  )}
                  {p.changed > 0 && (
                    <li className="flex gap-2">
                      <Info className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden />
                      <span>{plural(p.changed, "day")} already marked will change to {typeName}.</span>
                    </li>
                  )}
                  {p.off > 0 && (
                    <li className="flex gap-2">
                      <Info className="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden />
                      <span>{plural(p.off, "weekly off or holiday", "weekly offs and holidays")} in between stay as they are.</span>
                    </li>
                  )}
                  {p.not_employed > 0 && (
                    <li className="flex gap-2">
                      <Info className="mt-0.5 size-3.5 shrink-0 text-faint" aria-hidden />
                      <span>{plural(p.not_employed, "day")} before they joined or after they left are skipped.</span>
                    </li>
                  )}
                  {p.skipped.days > 0 && (
                    <li className="flex gap-2">
                      <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      <span>
                        {plural(p.skipped.days, "day")} in {p.skipped.months.join(", ")} {p.skipped.months.length === 1 ? "stays" : "stay"} as they are: payroll for{" "}
                        {p.skipped.months.length === 1 ? "that month is" : "those months is"} finalised.
                      </span>
                    </li>
                  )}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-muted">Working out the days…</p>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}
