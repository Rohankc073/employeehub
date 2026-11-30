import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AlertTriangle, CircleHelp } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "./Button";

export function ConfirmDialog({ open, onClose, onConfirm, title, children, confirmLabel, tone = "primary", loading, cancelLabel = "Cancel" }) {
  const ref = useRef(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const danger = tone === "danger";
  const Icon = danger ? AlertTriangle : CircleHelp;

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!loading) onClose();
      }}
      onClick={(e) => {
        // Clicking the backdrop closes it.
        if (e.target === e.currentTarget && !loading) onClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-surface p-0 shadow-pop backdrop:bg-nav/45 backdrop:backdrop-blur-[2px]"
    >
      {open && (
        <div className="p-6">
          <div className="flex gap-4">
            <span
              className={cn(
                "flex size-10 shrink-0 items-center justify-center rounded-full",
                danger ? "bg-danger-soft text-danger" : "bg-accent-soft text-accent"
              )}
            >
              <Icon className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold text-ink">{title}</h2>
              <div className="mt-1.5 text-sm leading-relaxed text-muted">{children}</div>
            </div>
          </div>
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={onClose} disabled={loading}>
              {cancelLabel}
            </Button>
            <Button variant={tone} onClick={onConfirm} loading={loading} autoFocus>
              {confirmLabel}
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}

const ConfirmContext = createContext(null);

/** One shared confirm dialog for the whole app: `if (await confirm({...})) doIt()`. */
export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const resolver = useRef(null);

  const confirm = useCallback(
    (opts) =>
      new Promise((resolve) => {
        resolver.current?.(false);
        resolver.current = resolve;
        setState(opts);
      }),
    []
  );

  const finish = (answer) => {
    resolver.current?.(answer);
    resolver.current = null;
    setState(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <ConfirmDialog
        open={Boolean(state)}
        onClose={() => finish(false)}
        onConfirm={() => finish(true)}
        title={state?.title}
        confirmLabel={state?.confirmLabel ?? "Confirm"}
        cancelLabel={state?.cancelLabel}
        tone={state?.tone}
      >
        {state?.body}
      </ConfirmDialog>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirm needs <ConfirmProvider>");
  return confirm;
}
