import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * A small floating menu anchored to an element (anchor = DOMRect or element).
 * Closes on outside click, Esc, scroll or resize. Keeps itself on screen.
 */
export function MenuPopover({ anchor, onClose, children, label, width = 208 }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);

  useLayoutEffect(() => {
    if (!anchor) return;
    const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor;
    const h = ref.current?.offsetHeight ?? 240;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = Math.min(Math.max(8, r.left + r.width / 2 - width / 2), vw - width - 8);
    let top = r.bottom + 6;
    if (top + h > vh - 8) top = Math.max(8, r.top - h - 6);
    setPos({ left, top });
  }, [anchor, width]);

  useEffect(() => {
    if (!anchor) return;
    const onDown = (e) => {
      if (ref.current?.contains(e.target)) return;
      if (anchor.contains?.(e.target)) return;
      onClose();
    };
    const onKey = (e) => e.key === "Escape" && onClose();
    const onMove = () => onClose();
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    // Focus the first item for keyboard users.
    requestAnimationFrame(() => ref.current?.querySelector("button:not(:disabled)")?.focus());
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [anchor, onClose]);

  if (!anchor) return null;
  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, width }}
      className="fixed z-50 overflow-hidden rounded-xl border border-line bg-surface p-1.5 shadow-pop"
      onKeyDown={(e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        const items = [...ref.current.querySelectorAll("button:not(:disabled)")];
        const i = items.indexOf(document.activeElement);
        items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      }}
    >
      {children}
    </div>,
    document.body
  );
}
