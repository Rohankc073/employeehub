import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

const variants = {
  primary: "bg-accent text-white shadow-sm shadow-accent/25 hover:bg-accent-hover active:bg-accent-hover disabled:bg-accent/50 disabled:shadow-none",
  secondary: "bg-surface text-ink border border-line-strong shadow-xs hover:bg-paper hover:border-faint/60 disabled:text-faint",
  ghost: "text-muted hover:text-ink hover:bg-paper",
  danger: "bg-danger text-white shadow-sm shadow-danger/25 hover:bg-danger/90 disabled:bg-danger/50 disabled:shadow-none",
};

const sizes = {
  sm: "h-8 px-3 text-[0.8125rem] gap-1.5 rounded-lg",
  md: "h-10 px-4 text-[0.84375rem] gap-2 rounded-lg",
  lg: "h-11 px-5 text-sm gap-2 rounded-xl",
};

export function Button({ variant = "primary", size = "md", loading = false, className, children, disabled, ...props }) {
  return (
    <button
      className={cn(
        "inline-flex cursor-pointer items-center justify-center font-semibold whitespace-nowrap transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100",
        variants[variant],
        sizes[size],
        className
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}
