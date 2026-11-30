import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Side panel built on <dialog>: the browser handles focus trapping, Esc and
 * the top layer. Used for create/edit forms so the list stays in view.
 */
export function Sheet({ open, onClose, title, description, children, footer, width = "max-w-xl" }) {
  const ref = useRef(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      // showModal focuses the first button (the close X); start in the first field instead.
      d.querySelector(".sheet-body :is(input, select, textarea):not([type=hidden]):not(:disabled)")?.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cn(
        "m-0 ml-auto h-dvh max-h-dvh w-full bg-transparent p-0 backdrop:bg-nav/40 backdrop:backdrop-blur-[2px] sm:p-3",
        width
      )}
    >
      {open && (
        <div className="flex h-full flex-col overflow-hidden bg-surface shadow-pop sm:rounded-2xl">
          <div className="flex items-start gap-4 border-b border-line px-6 py-5">
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold">{title}</h2>
              {description && <p className="mt-1 text-sm text-muted">{description}</p>}
            </div>
            <button type="button" onClick={onClose} className="-mr-2 rounded-lg p-1.5 text-muted hover:bg-paper hover:text-ink" aria-label="Close">
              <X className="size-5" />
            </button>
          </div>
          <div className="sheet-body flex-1 overflow-y-auto px-6 py-6">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line bg-paper/50 px-6 py-4">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}
