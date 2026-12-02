import { cn } from "@/lib/cn";

const tones = {
  neutral: "bg-paper text-muted border-line",
  ok: "bg-ok-soft text-ok border-ok/15",
  warn: "bg-warn-soft text-warn border-warn/15",
  danger: "bg-danger-soft text-danger border-danger/15",
  accent: "bg-accent-soft text-accent border-accent/15",
  info: "bg-info-soft text-info border-info/15",
};

export function Badge({ tone = "neutral", children, className }) {
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-[0.71875rem] font-semibold whitespace-nowrap", tones[tone], className)}>
      {children}
    </span>
  );
}
