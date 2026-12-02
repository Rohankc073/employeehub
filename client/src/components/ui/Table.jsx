import { cn } from "@/lib/cn";

export function Table({ children, busy }) {
  return (
    <div className={cn("relative overflow-x-auto rounded-xl border border-line bg-surface shadow-card transition-opacity", busy && "opacity-60")} aria-busy={busy || undefined}>
      <table className="w-full border-collapse text-left text-sm [&_tbody_tr:last-child_td]:border-b-0 [&_tbody_tr]:transition-colors">{children}</table>
    </div>
  );
}

export function Th({ children, className }) {
  return (
    <th scope="col" className={cn("h-11 border-b border-line bg-paper/70 px-4 text-[0.6875rem] font-semibold tracking-wider whitespace-nowrap text-faint uppercase first:pl-5 last:pr-5", className)}>
      {children}
    </th>
  );
}

export function Td({ children, className }) {
  return <td className={cn("border-b border-line px-4 py-3.5 align-middle first:pl-5 last:pr-5", className)}>{children}</td>;
}
