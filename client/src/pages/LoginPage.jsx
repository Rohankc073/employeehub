import { useForm } from "react-hook-form";
import { z } from "zod";
import { AlertCircle, ArrowRight, Building2, CalendarDays, FileText, Lock, Mail } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Logo } from "@/components/ui/Logo";
import { Field, Input, PasswordInput } from "@/components/ui/Field";
import { applyServerErrors, zodResolver } from "@/lib/form";

const schema = z.object({
  email: z.string().trim().min(1, "Enter your email address.").email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});

const POINTS = [
  [Building2, "All your companies"],
  [CalendarDays, "Nepali calendar"],
  [FileText, "Excel & PDF payroll"],
];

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
    // Desktop: exactly one screen, nothing to scroll. Phones scroll as normal.
    <div className="grid min-h-dvh bg-surface lg:h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:overflow-hidden">
      <BrandPanel />

      <main className="relative flex min-h-0 flex-col">
        {/* Phones and tablets: a slim brand strip instead of the side panel. */}
        <div className="bg-login px-6 py-7 lg:hidden">
          <Logo light nameClassName="text-lg" />
        </div>

        <div className="flex flex-1 items-start justify-center px-6 py-10 sm:items-center sm:px-10 lg:py-6">
          <div className="w-full max-w-[24rem] motion-safe:animate-rise 3xl:[zoom:1.2] 4xl:[zoom:1.35]">
            <h1 className="text-[1.75rem] leading-tight font-bold tracking-[-0.02em]">Sign in</h1>
            <p className="mt-2 text-[0.9375rem] text-muted">Welcome back. Enter your work email and password.</p>

            <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-8 flex flex-col gap-5">
              {formError && (
                <div role="alert" className="flex gap-2.5 rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-3 text-[0.8125rem] text-danger">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>{formError}</span>
                </div>
              )}

              <Field label="Email" error={errors.email?.message}>
                {(a) => (
                  <div className="relative">
                    <Mail className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-faint" aria-hidden />
                    <Input {...a} type="email" autoComplete="username" autoFocus placeholder="name@company.com" className="h-11 pl-10" {...register("email")} />
                  </div>
                )}
              </Field>

              <Field label="Password" error={errors.password?.message}>
                {(a) => (
                  <div className="relative">
                    <Lock className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-faint" aria-hidden />
                    <PasswordInput {...a} autoComplete="current-password" className="h-11 pl-10" {...register("password")} />
                  </div>
                )}
              </Field>

              <Button type="submit" size="lg" loading={login.isPending} className="group mt-2 w-full">
                Sign in
                <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
              </Button>
            </form>

            <p className="mt-6 border-t border-line pt-5 text-[0.8125rem] leading-relaxed text-muted">
              Forgot your password? Ask your super admin to reset it.
            </p>
          </div>
        </div>

        <p className="px-6 pb-5 text-center text-xs text-faint">© {new Date().getFullYear()} EmployeeHub</p>
      </main>
    </div>
  );
}

/** Left half on laptops and bigger. The card holds sample figures only: no names. */
function BrandPanel() {
  return (
    <aside className="relative hidden min-h-0 overflow-hidden bg-login text-white lg:block" aria-hidden>
      <div className="absolute inset-0 bg-dots [mask-image:radial-gradient(ellipse_at_top_right,black,transparent_70%)]" />

      <div className="relative flex h-full flex-col justify-between gap-8 px-12 py-10 xl:px-16 xl:py-12 3xl:[zoom:1.3] 4xl:[zoom:1.45]">
        <Logo light nameClassName="text-xl" />

        <div className="max-w-[30rem]">
          <h2 className="text-[2.25rem] leading-[1.12] font-extrabold tracking-[-0.03em] text-white xl:text-[2.6rem]">
            HR, attendance and payroll for <span className="text-nav-active">every company you run.</span>
          </h2>
          <p className="mt-4 text-base leading-relaxed text-[#c9d6ee]">Mark attendance each day. Payroll and payslips are ready at the end of the month.</p>

          <SummaryCard />
        </div>

        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[0.8125rem] text-[#c9d6ee] [@media(max-height:700px)]:hidden">
          {POINTS.map(([Icon, text]) => (
            <li key={text} className="flex items-center gap-2">
              <Icon className="size-4 text-nav-active" />
              {text}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

function SummaryCard() {
  return (
    <div className="mt-8 rounded-2xl bg-white p-5 text-ink shadow-[0_24px_60px_-24px_rgb(0_0_0/0.55)] motion-safe:animate-rise xl:p-6 [@media(max-height:640px)]:hidden">
      <div className="flex items-center justify-between">
        <p className="text-[0.8125rem] font-semibold text-muted">Payroll · this month</p>
        <span className="rounded-full bg-ok-soft px-2.5 py-0.5 text-xs font-semibold text-ok">Finalised</span>
      </div>
      <p className="mt-2 font-display text-[1.9rem] leading-none font-bold tracking-tight tabular-nums">6,11,433</p>
      <p className="mt-1.5 text-xs text-muted">Net pay for 10 people</p>

      <div className="mt-5 grid grid-cols-3 divide-x divide-line rounded-xl border border-line">
        {[
          ["Present today", "9 / 10"],
          ["On leave", "1"],
          ["Payslips", "10 ready"],
        ].map(([label, value]) => (
          <div key={label} className="px-3 py-2.5">
            <p className="text-[0.6875rem] font-medium text-muted">{label}</p>
            <p className="mt-0.5 text-sm font-bold tabular-nums">{value}</p>
          </div>
        ))}
      </div>

      <div className="mt-4">
        <div className="flex justify-between text-[0.6875rem] font-medium text-muted">
          <span>Attendance marked</span>
          <span className="tabular-nums">90%</span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper">
          <div className="h-full w-[90%] rounded-full bg-accent" />
        </div>
      </div>
    </div>
  );
}
