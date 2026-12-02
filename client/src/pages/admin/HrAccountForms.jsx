import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { applyServerErrors, zodResolver } from "@/lib/form";
import { cn } from "@/lib/cn";
import { copyText } from "@/lib/clipboard";
import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Field, Input, PasswordInput } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { accessConfirmOptions } from "./accessConfirm";

export const password = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(72, "Use 72 characters or fewer.")
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v), "Use both upper and lower case letters.")
  .refine((v) => /\d/.test(v), "Include at least one number.");

export const PASSWORD_HINT = "At least 10 characters, with upper and lower case letters and a number.";

/** Readable random password, e.g. "Kite-Rv7q-Mzp4" */
export function generatePassword() {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  const pw = `${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8).join("")}`;
  return password.safeParse(pw).success ? pw : generatePassword();
}

export function PasswordWithGenerate({ fieldProps, register, setValue, getValues }) {
  return (
    <div className="flex gap-2">
      <div className="flex-1">
        <PasswordInput {...fieldProps} autoComplete="new-password" className="font-mono" {...register("password")} />
      </div>
      <Button
        type="button"
        variant="secondary"
        onClick={() => setValue("password", generatePassword(), { shouldValidate: true, shouldDirty: true })}
        aria-label="Generate a password"
        title="Generate"
      >
        <RefreshCw className="size-4" aria-hidden />
      </Button>
      <Button
        type="button"
        variant="secondary"
        onClick={async (e) => {
          const v = getValues("password");
          if (!v) return toast.info("Type or generate a password first.");
          if (await copyText(v, e.currentTarget.parentElement)) toast.success("Password copied");
          else toast.error("Couldn't copy. Show the password with the eye button and copy it yourself.");
        }}
        aria-label="Copy password"
        title="Copy"
      >
        <Copy className="size-4" aria-hidden />
      </Button>
    </div>
  );
}

function CompanyPicker({ value, onChange, error }) {
  const { companies } = useAuth();
  const [filter, setFilter] = useState("");
  const shown = useMemo(
    () => companies.filter((c) => `${c.name} ${c.code}`.toLowerCase().includes(filter.trim().toLowerCase())),
    [companies, filter]
  );

  if (!companies.length) {
    return <p className="rounded-lg bg-warn-soft px-3 py-2.5 text-sm text-warn">Add a company first, then link this account to it.</p>;
  }

  return (
    <div className="flex flex-col gap-2">
      {companies.length > 8 && <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter companies" aria-label="Filter companies" />}
      <div className={cn("max-h-64 overflow-y-auto rounded-lg border bg-surface", error ? "border-danger" : "border-line-strong")}>
        {shown.map((c) => {
          const checked = value.includes(c.id);
          return (
            <label key={c.id} className="flex cursor-pointer items-center gap-3 border-b border-line px-3 py-2.5 text-sm last:border-b-0 hover:bg-paper">
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onChange(checked ? value.filter((x) => x !== c.id) : [...value, c.id])}
                className="size-4 accent-accent"
              />
              <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: c.color }} aria-hidden />
              <span className="flex-1 truncate">{c.name}</span>
              <span className="font-mono text-[0.6875rem] text-faint">{c.code}</span>
            </label>
          );
        })}
        {!shown.length && <p className="px-3 py-3 text-sm text-muted">No companies match.</p>}
      </div>
      <p className="text-[0.8125rem] text-muted">
        {value.length === 0 ? "No companies selected. The account can sign in but sees no records." : `${value.length} selected`}
      </p>
    </div>
  );
}

const baseSchema = {
  name: z.string().trim().min(2, "Enter the person's name.").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  phone: z.string().trim().max(30),
  companyIds: z.array(z.number()),
};
const createSchema = z.object({ ...baseSchema, password });
const editSchema = z.object(baseSchema);

export function HrAccountForm({ open, account, onClose }) {
  const isEdit = Boolean(account);
  const qc = useQueryClient();

  const { register, handleSubmit, control, reset, setValue, getValues, setError, formState } = useForm({
    resolver: zodResolver(isEdit ? editSchema : createSchema),
  });
  const { errors, isDirty } = formState;

  useEffect(() => {
    if (!open) return;
    reset(
      isEdit
        ? { name: account.name, email: account.email, phone: account.phone ?? "", companyIds: account.companies.map((c) => c.id) }
        : { name: "", email: "", phone: "", companyIds: [], password: generatePassword() }
    );
  }, [open, account, isEdit, reset]);

  const save = useMutation({
    mutationFn: (values) => (isEdit ? api.patch(`/hr-accounts/${account.id}`, values) : api.post("/hr-accounts", values)),
    onSuccess: ({ data }) => {
      toast.success(isEdit ? `${data.name} updated` : `Account created for ${data.name}. Share the password with them securely.`);
      qc.invalidateQueries({ queryKey: ["hr-accounts"] });
      onClose();
    },
    onError: (err) => {
      if (err.code === "CONFLICT") return setError("email", { message: err.message });
      if (!applyServerErrors(err, setError)) toast.error(err.message);
    },
  });

  // Confirm before this account gains or loses any company.
  const { companies } = useAuth();
  const confirm = useConfirm();
  const submit = async (values) => {
    const nameOf = (id) => companies.find((c) => c.id === id)?.name ?? "a company";
    const before = isEdit ? account.companies.map((c) => c.id) : [];
    const who = values.name.trim();
    const added = values.companyIds.filter((id) => !before.includes(id)).map((id) => ({ who, where: nameOf(id) }));
    const removed = before.filter((id) => !values.companyIds.includes(id)).map((id) => ({ who, where: nameOf(id) }));
    if ((added.length || removed.length) && !(await confirm(accessConfirmOptions({ added, removed })))) return;
    save.mutate(values);
  };

  return (
    <Sheet
      open={open}
      onClose={() => !save.isPending && onClose()}
      title={isEdit ? `Edit ${account.name}` : "Add HR account"}
      description={isEdit ? undefined : "The person signs in with this email and password, then can change the password."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="hr-form" loading={save.isPending} disabled={isEdit && !isDirty}>
            {isEdit ? "Save changes" : "Create account"}
          </Button>
        </>
      }
    >
      <form id="hr-form" onSubmit={handleSubmit(submit)} noValidate className="flex flex-col gap-5">
        <Field label="Full name" required error={errors.name?.message}>
          {(a) => <Input {...a} autoFocus {...register("name")} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email" required error={errors.email?.message}>
            {(a) => <Input {...a} type="email" autoComplete="off" {...register("email")} />}
          </Field>
          <Field label="Phone" error={errors.phone?.message}>
            {(a) => <Input {...a} type="tel" {...register("phone")} />}
          </Field>
        </div>

        {!isEdit && (
          <Field label="Starting password" required hint={PASSWORD_HINT} error={errors.password?.message}>
            {(a) => <PasswordWithGenerate fieldProps={a} register={register} setValue={setValue} getValues={getValues} />}
          </Field>
        )}

        <div className="flex flex-col gap-1.5">
          <span className="text-[0.8125rem] font-medium">Companies this person manages</span>
          <Controller control={control} name="companyIds" render={({ field }) => <CompanyPicker value={field.value ?? []} onChange={field.onChange} />} />
        </div>
      </form>
    </Sheet>
  );
}

export function ResetPasswordForm({ account, onClose }) {
  const { register, handleSubmit, reset, setValue, getValues, setError, formState } = useForm({
    resolver: zodResolver(z.object({ password })),
  });

  useEffect(() => {
    if (account) reset({ password: generatePassword() });
  }, [account, reset]);

  const save = useMutation({
    mutationFn: (values) => api.post(`/hr-accounts/${account.id}/reset-password`, values),
    onSuccess: () => {
      toast.success(`Password reset for ${account.name}. They've been signed out everywhere.`);
      onClose();
    },
    onError: (err) => {
      if (!applyServerErrors(err, setError)) toast.error(err.message);
    },
  });

  return (
    <Sheet
      open={Boolean(account)}
      onClose={() => !save.isPending && onClose()}
      width="max-w-md"
      title="Reset password"
      description={account && `${account.name} will be signed out on every device and must use the new password.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="reset-form" loading={save.isPending}>
            Reset password
          </Button>
        </>
      }
    >
      <form id="reset-form" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
        <Field label="New password" hint={PASSWORD_HINT} error={formState.errors.password?.message}>
          {(a) => <PasswordWithGenerate fieldProps={a} register={register} setValue={setValue} getValues={getValues} />}
        </Field>
      </form>
    </Sheet>
  );
}
