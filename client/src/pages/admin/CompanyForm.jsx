import { useEffect, useRef } from "react";
import { Controller, useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { applyServerErrors, zodResolver } from "@/lib/form";
import { DAYS } from "@/lib/format";
import { cn } from "@/lib/cn";
import { OFFICE_OPTIONS, officeOf } from "@/lib/offices";
import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Select } from "@/components/ui/FormFields";
import { Sheet } from "@/components/ui/Sheet";
import { CompanyTab } from "@/components/ui/CompanyTab";

const PALETTE = ["#0F6E66", "#3B5BA9", "#8A4FB0", "#B4621A", "#B23A56", "#2F7D32", "#1E6F9F", "#7A5C2E", "#5B5FC7", "#A23B2A"];

const schema = z.object({
  name: z.string().trim().min(2, "Enter the company name.").max(160),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,12}$/, "Use 2–12 letters or numbers, no spaces."),
  color: z.string(),
  weekly_off_days: z.array(z.string()).max(6, "At least one working day is needed."),
  address_line1: z.string().max(200),
  address_line2: z.string().max(200),
  city: z.string().max(100),
  state: z.string().max(100),
  postal_code: z.string().max(20),
  country: z.string().min(1, "Pick the country the office is in."),
  contact_email: z.union([z.literal(""), z.string().trim().email("Enter a valid email address.")]),
  contact_phone: z.string().max(30),
});

const empty = {
  name: "",
  code: "",
  color: PALETTE[0],
  weekly_off_days: ["SUN"],
  address_line1: "",
  address_line2: "",
  city: "",
  state: "",
  postal_code: "",
  country: "United Arab Emirates",
  contact_email: "",
  contact_phone: "",
};

/** "Shree Ram Logistics" -> "SRL" */
const suggestCode = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
    .slice(0, 6);

function Section({ title, children }) {
  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-3 text-xs font-medium tracking-wider text-faint uppercase">{title}</legend>
      {children}
    </fieldset>
  );
}

export function CompanyForm({ open, company, onClose, onCreated }) {
  const isEdit = Boolean(company);
  const qc = useQueryClient();
  const { refreshSession, companies } = useAuth();
  const codeTouched = useRef(false);

  const {
    register,
    handleSubmit,
    control,
    reset,
    watch,
    setValue,
    setError,
    formState: { errors, isDirty },
  } = useForm({ resolver: zodResolver(schema), defaultValues: empty });

  useEffect(() => {
    if (!open) return;
    codeTouched.current = isEdit;
    if (isEdit) reset({ ...Object.fromEntries(Object.keys(empty).map((k) => [k, company[k] ?? empty[k]])), country: officeOf(company.country).name });
    else {
      // Prefer a colour no other company uses yet, so labels stay distinguishable.
      const used = new Set(companies.map((c) => c.color.toUpperCase()));
      reset({ ...empty, color: PALETTE.find((c) => !used.has(c)) ?? PALETTE[companies.length % PALETTE.length] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, company, isEdit, reset]);

  const name = watch("name");
  useEffect(() => {
    if (!codeTouched.current) setValue("code", suggestCode(name || ""));
  }, [name, setValue]);

  const save = useMutation({
    mutationFn: (values) => (isEdit ? api.patch(`/companies/${company.id}`, values) : api.post("/companies", values)),
    onSuccess: ({ data }) => {
      toast.success(isEdit ? `${data.name} updated` : `${data.name} added`);
      qc.invalidateQueries({ queryKey: ["companies"] });
      refreshSession();
      onClose();
      if (!isEdit) onCreated?.(data);
    },
    onError: (err) => {
      if (err.code === "CONFLICT") return setError("code", { message: err.message });
      if (!applyServerErrors(err, setError)) toast.error(err.message);
    },
  });

  const preview = { code: watch("code") || "CODE", color: watch("color") };
  const office = officeOf(watch("country"));

  return (
    <Sheet
      open={open}
      onClose={() => !save.isPending && onClose()}
      title={isEdit ? `Edit ${company.name}` : "Add company"}
      description={isEdit ? undefined : "Next you'll choose who manages it: an existing HR or a new one."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="company-form" loading={save.isPending} disabled={isEdit && !isDirty}>
            {isEdit ? "Save changes" : "Add company"}
          </Button>
        </>
      }
    >
      <form id="company-form" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate className="flex flex-col gap-9">
        <Section title="Identity">
          <Field label="Company name" required error={errors.name?.message}>
            {(a) => <Input {...a} autoFocus {...register("name")} />}
          </Field>

          <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
            <Field label="Short code" required hint="Shown on every screen." error={errors.code?.message}>
              {(a) => (
                <Input
                  {...a}
                  className="font-mono uppercase"
                  maxLength={12}
                  {...register("code", { onChange: () => (codeTouched.current = true) })}
                />
              )}
            </Field>

            <Controller
              control={control}
              name="color"
              render={({ field }) => (
                <div className="flex flex-col gap-1.5">
                  <span className="text-[0.8125rem] font-medium">Colour</span>
                  <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Company colour">
                    {PALETTE.map((c) => (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={field.value === c}
                        aria-label={c}
                        onClick={() => field.onChange(c)}
                        className="flex size-8 items-center justify-center rounded-md ring-offset-2 ring-offset-surface aria-checked:ring-2 aria-checked:ring-ink"
                        style={{ backgroundColor: c }}
                      >
                        {field.value === c && <Check className="size-4 text-white" aria-hidden />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            />
          </div>

          <div className="flex items-center gap-3 rounded-lg bg-paper px-3 py-2.5 text-sm text-muted">
            <CompanyTab company={preview} />
            <span>Preview of the label HR will see</span>
          </div>
        </Section>

        <Section title="Weekly off">
          <Controller
            control={control}
            name="weekly_off_days"
            render={({ field }) => (
              <div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Weekly off days">
                  {DAYS.map((d) => {
                    const on = field.value.includes(d.value);
                    return (
                      <button
                        key={d.value}
                        type="button"
                        aria-pressed={on}
                        onClick={() => field.onChange(on ? field.value.filter((x) => x !== d.value) : [...field.value, d.value])}
                        className={cn(
                          "h-9 w-14 rounded-lg border text-sm font-medium transition-colors",
                          on ? "border-ink bg-ink text-white" : "border-line-strong bg-surface text-muted hover:text-ink"
                        )}
                      >
                        {d.short}
                      </button>
                    );
                  })}
                </div>
                <p className={cn("mt-1.5 text-[0.8125rem]", errors.weekly_off_days ? "text-danger" : "text-muted")}>
                  {errors.weekly_off_days?.message || "Default for every employee in this company. HR can change it for one person."}
                </p>
              </div>
            )}
          />
        </Section>

        <Section title="Address">
          <Field label="Office country" required error={errors.country?.message} hint="Sets the local time for attendance reminders, the usual salary currency and how phone numbers and addresses are labelled.">
            {(a) => <Select {...a} options={OFFICE_OPTIONS} placeholder="Pick a country" {...register("country")} />}
          </Field>
          <Field label="Address line 1" error={errors.address_line1?.message}>
            {(a) => <Input {...a} autoComplete="address-line1" {...register("address_line1")} />}
          </Field>
          <Field label="Address line 2" error={errors.address_line2?.message}>
            {(a) => <Input {...a} autoComplete="address-line2" {...register("address_line2")} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="City">{(a) => <Input {...a} {...register("city")} />}</Field>
            <Field label={office.state}>{(a) => <Input {...a} {...register("state")} />}</Field>
            <Field label={office.postal}>{(a) => <Input {...a} {...register("postal_code")} />}</Field>
          </div>
        </Section>

        <Section title="Contact">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Email" error={errors.contact_email?.message}>
              {(a) => <Input {...a} type="email" {...register("contact_email")} />}
            </Field>
            <Field label="Phone" error={errors.contact_phone?.message}>
              {(a) => <Input {...a} type="tel" placeholder={office.phone} {...register("contact_phone")} />}
            </Field>
          </div>
        </Section>
      </form>
    </Sheet>
  );
}
