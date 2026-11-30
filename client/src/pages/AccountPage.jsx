import { useForm } from "react-hook-form";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { applyServerErrors, zodResolver } from "@/lib/form";
import { Button } from "@/components/ui/Button";
import { Field, PasswordInput } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";

const schema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: z
      .string()
      .min(10, "Use at least 10 characters.")
      .max(72, "Use 72 characters or fewer.")
      .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v), "Use both upper and lower case letters.")
      .refine((v) => /\d/.test(v), "Include at least one number."),
    confirm: z.string(),
  })
  .refine((v) => v.newPassword === v.confirm, { path: ["confirm"], message: "Passwords don't match." });

export default function AccountPage() {
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { currentPassword: "", newPassword: "", confirm: "" } });

  const change = useMutation({
    mutationFn: ({ currentPassword, newPassword }) => api.post("/auth/change-password", { currentPassword, newPassword }),
    onSuccess: () => {
      reset();
      toast.success("Password changed. Other devices have been signed out.");
    },
    onError: (err) => {
      if (!applyServerErrors(err, setError)) toast.error(err.message);
    },
  });

  return (
    <div className="max-w-lg">
      <PageHeader title="Change password" description="Changing your password signs you out on every other device." />

      <form onSubmit={handleSubmit((v) => change.mutate(v))} noValidate className="flex flex-col gap-5 rounded-xl border border-line bg-surface p-6 shadow-card">
        <Field label="Current password" error={errors.currentPassword?.message}>
          {(a) => <PasswordInput {...a} autoComplete="current-password" {...register("currentPassword")} />}
        </Field>
        <Field label="New password" hint="At least 10 characters, with upper and lower case letters and a number." error={errors.newPassword?.message}>
          {(a) => <PasswordInput {...a} autoComplete="new-password" {...register("newPassword")} />}
        </Field>
        <Field label="Confirm new password" error={errors.confirm?.message}>
          {(a) => <PasswordInput {...a} autoComplete="new-password" {...register("confirm")} />}
        </Field>
        <div>
          <Button type="submit" loading={change.isPending}>
            Change password
          </Button>
        </div>
      </form>
    </div>
  );
}
