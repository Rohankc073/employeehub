import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "./Button";

export function PageLoader({ label = "Loading" }) {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-muted" role="status">
      <Loader2 className="size-5 animate-spin" aria-hidden />
      <span className="text-sm">{label}…</span>
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-danger-soft text-danger">
        <AlertTriangle className="size-5" aria-hidden />
      </span>
      <p className="text-[0.9375rem] text-ink">{error?.message || "This page couldn't load."}</p>
      {error?.requestId && <p className="font-mono text-xs text-faint">Ref {error.requestId}</p>}
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, children, action }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line-strong bg-paper/40 px-6 py-14 text-center">
      {Icon && (
        <span className="mb-2 flex size-12 items-center justify-center rounded-full bg-accent-soft text-accent ring-8 ring-accent-soft/40">
          <Icon className="size-5" aria-hidden />
        </span>
      )}
      <p className="text-[0.9375rem] font-semibold text-ink">{title}</p>
      {children && <p className="max-w-sm text-sm text-muted">{children}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
