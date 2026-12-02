import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, LogOut, Pencil, Plus, Trash2, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { applyServerErrors } from "@/lib/form";
import { formatDate } from "@/lib/format";
import { EXIT_STATUS, EXIT_TYPES, daysUntil } from "@/lib/exits";
import { labelOf } from "@/lib/employees";
import { cn } from "@/lib/cn";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { FieldGrid } from "@/components/ui/FormFields";
import { Sheet } from "@/components/ui/Sheet";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { ErrorState, PageLoader } from "@/components/ui/States";
import { assetName } from "@/lib/assets";
import { AssetIcon } from "../assets/AssetSheets";

function useExitInvalidation(employee) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["exit", employee.id] });
    qc.invalidateQueries({ queryKey: ["exits", employee.company_id] });
    qc.invalidateQueries({ queryKey: ["employee", employee.company_id] });
    qc.invalidateQueries({ queryKey: ["employees", employee.company_id] });
    qc.invalidateQueries({ queryKey: ["stats", employee.company_id] });
  };
}

/** Start or edit an exit. With `exit` it edits; otherwise it starts one. */
export function ExitDetailsSheet({ open, onClose, employee, exit, onStarted }) {
  const invalidate = useExitInvalidation(employee);
  const { register, handleSubmit, reset, setError, formState } = useForm();
  const isEdit = Boolean(exit);

  useEffect(() => {
    if (!open) return;
    reset(
      isEdit
        ? { exit_type: exit.exit_type, notice_date: exit.notice_date, last_working_day: exit.last_working_day, reason: exit.reason ?? "" }
        : { exit_type: "resignation", last_working_day: "", reason: "" }
    );
  }, [open, exit, isEdit, reset]);

  const save = useMutation({
    mutationFn: (v) =>
      isEdit ? api.patch(`/companies/${employee.company_id}/exits/${exit.id}`, v) : api.post(`/companies/${employee.company_id}/employees/${employee.id}/exit`, v),
    onSuccess: () => {
      toast.success(isEdit ? "Exit details saved" : `Exit started for ${employee.full_name}`);
      invalidate();
      onClose();
      if (!isEdit) onStarted?.();
    },
    onError: (err) => {
      if (err.code === "CONFLICT") return toast.error(err.message);
      if (!applyServerErrors(err, setError)) toast.error(err.message);
    },
  });

  return (
    <Sheet
      open={open}
      onClose={() => !save.isPending && onClose()}
      width="max-w-lg"
      title={isEdit ? "Edit exit details" : `Start exit for ${employee.full_name}`}
      description={isEdit ? undefined : "We’ll list the assets they have and the tasks to finish before they go."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="exit-form" variant={isEdit ? "primary" : "danger"} loading={save.isPending}>
            {isEdit ? "Save" : "Start exit"}
          </Button>
        </>
      }
    >
      <form id="exit-form" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
        <FieldGrid
          register={register}
          errors={formState.errors}
          fields={[
            { name: "last_working_day", label: "Last working day", type: "date", required: true },
            { name: "exit_type", label: "Why", type: "select", options: EXIT_TYPES, required: true },
            ...(isEdit ? [{ name: "notice_date", label: "Notice given on", type: "date", required: true }] : []),
            { name: "reason", label: "Notes", type: "textarea", span: 2, placeholder: "e.g. Moving back to India" },
          ]}
        />
      </form>
    </Sheet>
  );
}

function itemLabel(item) {
  if (item.kind !== "asset") return item.title;
  const name = assetName({ type: item.asset_type, brand: item.brand, model: item.model, sim_provider: item.sim_provider });
  return `${name} given back`;
}

function ChecklistRow({ item, editable, busy, onTick, onRemove }) {
  const isAsset = item.kind === "asset";
  const lost = isAsset && item.is_done && item.asset_status === "lost";
  return (
    <li className="group flex items-center gap-3 px-5 py-3">
      <button
        type="button"
        role="checkbox"
        aria-checked={item.is_done}
        aria-label={itemLabel(item)}
        disabled={!editable || busy}
        onClick={onTick}
        className={cn(
          "flex size-5 shrink-0 items-center justify-center rounded border-2 transition-colors",
          item.is_done ? "border-ok bg-ok text-white" : "border-line-strong hover:border-accent",
          !editable && "cursor-default"
        )}
      >
        {item.is_done && <Check className="size-3.5" strokeWidth={3} />}
      </button>
      {isAsset && <AssetIcon type={item.asset_type} size="sm" />}
      <div className="min-w-0 flex-1">
        <p className={cn("text-[0.8125rem] font-medium", item.is_done && "text-muted")}>
          {itemLabel(item)}
          {isAsset && <span className="ml-1.5 font-mono text-[0.6875rem] font-normal text-faint">{item.asset_tag}</span>}
        </p>
        {item.is_done && (
          <p className="text-xs text-muted">
            {lost ? `Recorded as not returned · ${formatDate(item.done_on)}` : `${formatDate(item.done_on)}${!isAsset && item.done_by_name ? ` · ${item.done_by_name}` : ""}`}
          </p>
        )}
      </div>
      {!isAsset && editable && (
        <button
          type="button"
          onClick={onRemove}
          className="rounded-md p-1.5 text-faint opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-danger-soft hover:text-danger"
          aria-label={`Remove ${item.title}`}
        >
          <Trash2 className="size-3.5" />
        </button>
      )}
    </li>
  );
}

function DaysLeft({ date }) {
  const left = daysUntil(date);
  const text = left > 1 ? `${left} days left` : left === 1 ? "Tomorrow" : left === 0 ? "Today" : `${-left} days ago`;
  return <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", left < 0 ? "bg-danger-soft text-danger" : "bg-warn-soft text-warn")}>{text}</span>;
}

export function ExitTab({ employee }) {
  const base = `/companies/${employee.company_id}`;
  const invalidate = useExitInvalidation(employee);
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newItem, setNewItem] = useState("");
  const confirm = useConfirm();

  const query = useQuery({ queryKey: ["exit", employee.id], queryFn: () => api.get(`${base}/employees/${employee.id}/exit`) });
  const exit = query.data?.data;
  const exitBase = exit ? `${base}/exits/${exit.id}` : null;

  const onSaved = (res) => {
    qc.setQueryData(["exit", employee.id], res);
    invalidate();
    qc.invalidateQueries({ queryKey: ["employee-assets", employee.id] });
    qc.invalidateQueries({ queryKey: ["assets", employee.company_id] });
  };
  const onError = (err) => toast.error(err.message);

  const tick = useMutation({ mutationFn: (item) => api.patch(`${exitBase}/items/${item.id}`, { is_done: !item.is_done }), onSuccess: onSaved, onError });
  const remove = useMutation({ mutationFn: (item) => api.delete(`${exitBase}/items/${item.id}`), onSuccess: onSaved, onError });
  const add = useMutation({
    mutationFn: () => api.post(`${exitBase}/items`, { title: newItem }),
    onSuccess: (res) => {
      setNewItem("");
      setAdding(false);
      onSaved(res);
    },
    onError,
  });
  const complete = useMutation({
    mutationFn: () => api.post(`${exitBase}/complete`),
    onSuccess: (res) => {
      toast.success(`${employee.full_name} has left`);
      onSaved(res);
    },
    onError,
  });

  if (query.isPending) return <PageLoader label="Loading exit" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;
  if (!exit) return null;

  // Asset lines change the asset itself, and removing a task can't be undone, so ask first.
  const onTick = async (i) => {
    if (i.kind === "asset") {
      const label = `${itemLabel(i).replace(/ given back$/, "")} (${i.asset_tag})`;
      const ok = await confirm(
        i.is_done
          ? {
              title: "Undo the return?",
              body: <><span className="font-medium text-ink">{label}</span> will show as still with {employee.full_name}.</>,
              confirmLabel: "Yes, undo",
            }
          : {
              title: "Mark as given back?",
              body: <><span className="font-medium text-ink">{label}</span> will be recorded as returned by {employee.full_name} today, in its current condition.</>,
              confirmLabel: "Yes, given back",
            }
      );
      if (!ok) return;
    }
    tick.mutate(i);
  };
  const onRemove = async (i) => {
    const ok = await confirm({ title: "Remove this task?", body: <>“{i.title}” will be taken off the checklist.</>, confirmLabel: "Remove", tone: "danger" });
    if (ok) remove.mutate(i);
  };
  const onComplete = async () => {
    const ok = await confirm({
      title: `Complete ${employee.full_name}'s exit?`,
      body: <>They move to Former employees and their status becomes Exited. You can still rejoin them later if needed.</>,
      confirmLabel: "Yes, complete exit",
      tone: "danger",
    });
    if (ok) complete.mutate();
  };

  const inProgress = exit.status === "in_progress";
  const canReactivate = exit.status !== "cancelled" && ["on_notice", "exited"].includes(employee.status);
  const firstName = employee.full_name.split(" ")[0];
  const remaining = exit.progress.total - exit.progress.done;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      {/* Summary: when, why, and the two actions HR needs. */}
      <section className="rounded-xl border border-line bg-surface shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[0.9375rem] font-semibold">
                {exit.status === "completed" ? `Left on ${formatDate(exit.last_working_day)}` : exit.status === "cancelled" ? "Exit cancelled" : `Leaving on ${formatDate(exit.last_working_day)}`}
              </h2>
              {inProgress ? <DaysLeft date={exit.last_working_day} /> : <Badge tone={EXIT_STATUS[exit.status].tone}>{EXIT_STATUS[exit.status].label}</Badge>}
            </div>
            <p className="mt-1 text-[0.8125rem] text-muted">
              {labelOf(EXIT_TYPES, exit.exit_type)} · notice given {formatDate(exit.notice_date)}
              {exit.status === "completed" && exit.completed_by_name ? ` · closed by ${exit.completed_by_name}` : ""}
            </p>
            {exit.reason && <p className="mt-2 text-[0.8125rem] whitespace-pre-line">{exit.reason}</p>}
            {exit.status === "cancelled" && exit.cancel_reason && <p className="mt-2 text-[0.8125rem] text-muted">Cancelled: {exit.cancel_reason}</p>}
          </div>
          <div className="flex shrink-0 gap-2">
            {exit.status !== "cancelled" && (
              <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                <Pencil className="size-3.5" aria-hidden />
                Edit
              </Button>
            )}
            {canReactivate && (
              <Button variant="secondary" size="sm" onClick={() => setCancelling(true)}>
                <UserCheck className="size-3.5" aria-hidden />
                {inProgress ? "Not leaving" : "Rejoin"}
              </Button>
            )}
          </div>
        </div>
      </section>

      {exit.status !== "cancelled" && (
        <section className="rounded-xl border border-line bg-surface shadow-card">
          <header className="flex items-center justify-between border-b border-line px-5 py-3">
            <h2 className="text-sm font-semibold">{inProgress ? `Before ${firstName} leaves` : "Checklist"}</h2>
            <span className={cn("text-xs font-medium tabular-nums", remaining ? "text-muted" : "text-ok")}>
              {exit.progress.done} of {exit.progress.total} done
            </span>
          </header>

          <ul className="divide-y divide-line">
            {exit.items.map((i) => (
              <ChecklistRow key={i.id} item={i} editable={inProgress} busy={tick.isPending} onTick={() => onTick(i)} onRemove={() => onRemove(i)} />
            ))}
            {exit.items.length === 0 && <li className="px-5 py-4 text-[0.8125rem] text-muted">Nothing to do.</li>}
          </ul>

          {inProgress &&
            (adding ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newItem.trim()) add.mutate();
                }}
                className="flex gap-2 border-t border-line px-5 py-3"
              >
                <Input autoFocus value={newItem} onChange={(e) => setNewItem(e.target.value)} placeholder="e.g. Return parking card" aria-label="New task" maxLength={200} />
                <Button type="submit" loading={add.isPending} disabled={!newItem.trim()}>
                  Add
                </Button>
                <Button type="button" variant="ghost" onClick={() => (setAdding(false), setNewItem(""))}>
                  Cancel
                </Button>
              </form>
            ) : (
              <button type="button" onClick={() => setAdding(true)} className="flex w-full items-center gap-2 border-t border-line px-5 py-3 text-[0.8125rem] font-medium text-accent hover:bg-accent-soft/40">
                <Plus className="size-4" aria-hidden />
                Add a task
              </button>
            ))}

          {inProgress && (
            <div className="flex flex-col gap-2 border-t border-line bg-paper/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-muted">{remaining ? `Tick the ${remaining === 1 ? "last item" : `${remaining} open items`} to finish.` : `All done. ${firstName} moves to Former employees.`}</p>
              <Button onClick={onComplete} disabled={!exit.can_complete} loading={complete.isPending}>
                <LogOut className="size-4" aria-hidden />
                Complete exit
              </Button>
            </div>
          )}
        </section>
      )}

      <ExitDetailsSheet open={editing} onClose={() => setEditing(false)} employee={employee} exit={exit} />
      <CancelExitSheet open={cancelling} onClose={() => setCancelling(false)} employee={employee} exit={exit} />
    </div>
  );
}

function CancelExitSheet({ open, onClose, employee, exit }) {
  const invalidate = useExitInvalidation(employee);
  const qc = useQueryClient();
  const completed = exit.status === "completed";
  const { register, handleSubmit, reset, formState } = useForm();
  useEffect(() => {
    if (open) reset({ reason: "" });
  }, [open, reset]);
  const cancel = useMutation({
    mutationFn: (v) => api.post(`/companies/${employee.company_id}/exits/${exit.id}/cancel`, v),
    onSuccess: () => {
      toast.success(`${employee.full_name} is active again`);
      qc.invalidateQueries({ queryKey: ["employee-assets", employee.id] });
      invalidate();
      onClose();
    },
    onError: (err) => toast.error(err.message),
  });
  return (
    <Sheet
      open={open}
      onClose={() => !cancel.isPending && onClose()}
      width="max-w-md"
      title={`Make ${employee.full_name} active again?`}
      description={
        completed
          ? "Their completed exit is undone. They go back to Current employees with the same employee ID."
          : "This exit is cancelled and they go back to Active. Assets they still hold stay with them."
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={cancel.isPending}>
            Keep as is
          </Button>
          <Button type="submit" form="cancel-exit-form" loading={cancel.isPending}>
            Make active again
          </Button>
        </>
      }
    >
      <form id="cancel-exit-form" onSubmit={handleSubmit((v) => cancel.mutate(v))} noValidate>
        <FieldGrid register={register} errors={formState.errors} fields={[{ name: "reason", label: "Why", type: "textarea", span: 2, placeholder: completed ? "e.g. Rejoined" : "e.g. Withdrew resignation" }]} />
      </form>
    </Sheet>
  );
}
