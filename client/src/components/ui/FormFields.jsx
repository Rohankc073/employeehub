import { forwardRef } from "react";
import { cn } from "@/lib/cn";
import { Field, Input } from "./Field";

const selectBase =
  "select-chevron w-full h-10 cursor-pointer rounded-lg border bg-surface px-3 text-sm text-ink outline-none transition-colors hover:border-faint/70 focus:border-accent focus:ring-3 focus:ring-accent/12";

export const Select = forwardRef(function Select({ options, placeholder = "Select", className, ...props }, ref) {
  return (
    <select ref={ref} className={cn(selectBase, props["aria-invalid"] ? "border-danger" : "border-line-strong", className)} {...props}>
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
});

export const Textarea = forwardRef(function Textarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      rows={3}
      className={cn(
        "w-full rounded-lg border bg-surface px-3 py-2.5 text-sm text-ink outline-none placeholder:text-faint focus:border-accent focus:ring-3 focus:ring-accent/12",
        props["aria-invalid"] ? "border-danger" : "border-line-strong",
        className
      )}
      {...props}
    />
  );
});

/**
 * Renders a list of field configs against react-hook-form.
 * config: { name, label, type, options, required, hint, span, placeholder }
 */
export function FieldGrid({ fields, register, errors }) {
  return (
    <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
      {fields.map((f) => (
        <Field key={f.name} label={f.label} required={f.required} hint={f.hint} error={errors[f.name]?.message} className={f.span === 2 ? "sm:col-span-2" : undefined}>
          {(a) =>
            f.type === "select" ? (
              <Select {...a} options={f.options} placeholder={f.placeholder} {...register(f.name)} />
            ) : f.type === "textarea" ? (
              <Textarea {...a} placeholder={f.placeholder} {...register(f.name)} />
            ) : (
              <Input
                {...a}
                type={f.type || "text"}
                placeholder={f.placeholder}
                inputMode={f.inputMode}
                autoComplete={f.autoComplete || "off"}
                className={f.mono ? "font-mono" : undefined}
                {...register(f.name, f.type === "number" ? { valueAsNumber: false } : undefined)}
              />
            )
          }
        </Field>
      ))}
    </div>
  );
}

export function FormSection({ title, description, children }) {
  return (
    <fieldset className="flex flex-col gap-4">
      <div>
        <legend className="text-[0.8125rem] font-semibold text-ink">{title}</legend>
        {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
      </div>
      {children}
    </fieldset>
  );
}
