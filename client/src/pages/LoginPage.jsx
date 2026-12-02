import { useForm } from "react-hook-form";
import { z } from "zod";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";
import { Field, Input, PasswordInput } from "@/components/ui/Field";
import { applyServerErrors, zodResolver } from "@/lib/form";

const schema = z.object({
  email: z.string().trim().min(1, "Enter your email address.").email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});

const POINTS = ["Every company in one place", "Employee records, documents and salary", "Assets, documents and exits"];

export default function LoginPage() {
  const { login } = useAuth();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { email: "", password: "" } });

  const onSubmit = (values) => login.mutate(values, { onError: (err) => applyServerErrors(err, setError) });
  const formError = login.error && !login.error.fields ? login.error.message : null;

  return (
    <div className="grid min-h-dvh bg-surface lg:grid-cols-2">
      <aside className="relative hidden overflow-hidden bg-brand lg:flex lg:flex-col lg:justify-between lg:p-12" aria-hidden>
        <div className="absolute -top-24 -right-24 size-96 rounded-full bg-white/10 blur-3xl" />
        <div className="absolute -bottom-40 -left-24 size-[28rem] rounded-full border-[56px] border-white/[0.04]" />
        <div className="absolute top-1/3 -right-32 size-80 rounded-full border-[40px] border-white/[0.04]" />
        <Logo light className="relative" nameClassName="text-lg" />

        <div className="relative">
          <h2 className="max-w-md text-3xl leading-tight font-semibold text-white">People management for all your companies</h2>
          <ul className="mt-6 space-y-3">
            {POINTS.map((p) => (
              <li key={p} className="flex items-center gap-3 text-[0.9375rem] text-white/85">
                <CheckCircle2 className="size-5 text-nav-active" />
                {p}
              </li>
            ))}
          </ul>

          <div className="mt-12 max-w-sm rounded-xl bg-white/95 p-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-full bg-accent text-sm font-semibold text-white">AK</span>
              <div>
                <p className="text-sm font-semibold text-ink">Aarav Kapoor</p>
                <p className="text-xs text-muted">Sales Executive · Dubai</p>
              </div>
              <span className="ml-auto rounded-full bg-ok-soft px-2 py-0.5 text-[0.6875rem] font-medium text-ok">Active</span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              {[
                ["Laptop", "Given"],
                ["Visa", "Valid"],
                ["Salary", "AED 6,500"],
              ].map(([a, b]) => (
                <div key={a} className="rounded-lg bg-paper px-2 py-2">
                  <p className="text-[0.6875rem] text-muted">{a}</p>
                  <p className="text-xs font-semibold text-ink">{b}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <p className="relative text-xs text-white/60">Access is managed by your organisation’s administrator.</p>
      </aside>

      <main className="flex items-center justify-center bg-paper px-4 py-12 sm:px-8 lg:bg-surface">
        <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-8 shadow-card lg:border-0 lg:p-0 lg:shadow-none">
          <Logo className="mb-10 lg:hidden" nameClassName="text-lg" />

          <h1 className="text-2xl font-semibold">Welcome back</h1>
          <p className="mt-1.5 text-muted">Sign in to continue.</p>

          <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-8 flex flex-col gap-5">
            {formError && (
              <div role="alert" className="flex gap-2.5 rounded-md border border-danger/20 bg-danger-soft px-3.5 py-3 text-[0.8125rem] text-danger">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>{formError}</span>
              </div>
            )}

            <Field label="Email" error={errors.email?.message}>
              {(a) => <Input {...a} type="email" autoComplete="username" autoFocus className="h-10" {...register("email")} />}
            </Field>

            <Field label="Password" error={errors.password?.message}>
              {(a) => <PasswordInput {...a} autoComplete="current-password" className="h-10" {...register("password")} />}
            </Field>

            <Button type="submit" size="lg" loading={login.isPending} className="mt-1 w-full">
              Sign in
            </Button>
          </form>

          <p className="mt-8 text-[0.8125rem] text-muted">Forgot your password? Ask your super admin to reset it.</p>
        </div>
      </main>
    </div>
  );
}
