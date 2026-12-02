import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { applyServerErrors } from "@/lib/form";
import { Button } from "@/components/ui/Button";
import { FieldGrid } from "@/components/ui/FormFields";
import { Sheet } from "@/components/ui/Sheet";

/** Read-only card of label/value pairs with an Edit button, like a Keka profile section. */
export function InfoCard({ title, items, onEdit, children, action }) {
  return (
    <section className="rounded-xl border border-line bg-surface shadow-card">
      <header className="flex items-center justify-between border-b border-line px-5 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {onEdit && (
          <Button variant="ghost" size="sm" onClick={onEdit} className="-mr-2 text-accent hover:text-accent">
            <Pencil className="size-3.5" aria-hidden />
            Edit
          </Button>
        )}
        {action}
      </header>
      {items && (
        <dl className="grid gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-2">
          {items.map(([label, value, opts]) => (
            <div key={label} className={opts?.span === 2 ? "sm:col-span-2" : undefined}>
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="mt-0.5 text-[0.8125rem] font-medium break-words text-ink">{value === null || value === undefined || value === "" ? <span className="font-normal text-faint">Not added</span> : value}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </section>
  );
}

/**
 * Sheet that edits one section of an employee. `fields` is a FieldGrid config;
 * `toForm` maps the employee to form values; `toBody` maps form values to the PATCH body.
 */
export function EditSectionSheet({ open, onClose, title, description, employee, companyId, fields, toForm, toBody = (v) => v, extra }) {
  const qc = useQueryClient();
  const { register, handleSubmit, reset, setError, control, formState } = useForm();

  useEffect(() => {
    if (open) reset(toForm(employee));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, employee, reset]);

  const save = useMutation({
    mutationFn: (values) => api.patch(`/companies/${companyId}/employees/${employee.id}`, toBody(values)),
    onSuccess: ({ data }) => {
      qc.setQueryData(["employee", companyId, String(employee.id)], (old) => (old ? { data: { ...old.data, ...data } } : old));
      qc.invalidateQueries({ queryKey: ["employee", companyId, String(employee.id)] });
      qc.invalidateQueries({ queryKey: ["employees", companyId] });
      toast.success(`${title} saved`);
      onClose();
    },
    onError: (err) => {
      if (err.code === "CONFLICT") return setError("employee_code", { message: err.message });
      if (!applyServerErrors(err, setError)) toast.error(err.message);
    },
  });

  return (
    <Sheet
      open={open}
      onClose={() => !save.isPending && onClose()}
      title={`Edit ${title.toLowerCase()}`}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="edit-section" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="edit-section" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate className="flex flex-col gap-6">
        {fields.length > 0 && <FieldGrid fields={fields} register={register} errors={formState.errors} />}
        {extra?.({ control, register, errors: formState.errors })}
      </form>
    </Sheet>
  );
}
