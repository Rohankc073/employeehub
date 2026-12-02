import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, X } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";

/** Searchable picker for one current employee (e.g. reporting manager). */
export function EmployeePicker({ companyId, value, valueLabel, onChange, excludeId, placeholder = "Search by name or ID", invalid, includeCandidates = false }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [label, setLabel] = useState(valueLabel || "");
  const ref = useRef(null);

  useEffect(() => setLabel(valueLabel || ""), [valueLabel]);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 200);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (!open) return;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const results = useQuery({
    queryKey: ["employee-picker", companyId, debounced, includeCandidates],
    queryFn: ({ signal }) =>
      api.get(`/companies/${companyId}/employees`, { query: { q: debounced, pageSize: 8, status: includeCandidates ? "open" : "current", sort: "full_name" }, signal }),
    enabled: open,
  });
  const rows = (results.data?.data ?? []).filter((r) => r.id !== excludeId);

  return (
    <div ref={ref} className="relative">
      {value && !open ? (
        <div className={cn("flex h-10 items-center gap-2 rounded-lg border bg-surface px-2.5 text-sm", invalid ? "border-danger" : "border-line-strong")}>
          <Avatar name={label} size="sm" className="size-6 text-[0.625rem]" />
          <button type="button" className="flex-1 truncate text-left" onClick={() => setOpen(true)}>
            {label || "Selected"}
          </button>
          <button
            type="button"
            onClick={() => {
              onChange(null, "");
              setLabel("");
            }}
            className="rounded p-0.5 text-faint hover:text-ink"
            aria-label="Clear"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ) : (
        <div className="relative">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onFocus={() => setOpen(true)}
            placeholder={placeholder}
            className={cn(
              "h-10 w-full rounded-lg border bg-surface px-3 pr-8 text-sm outline-none placeholder:text-faint focus:border-accent focus:ring-3 focus:ring-accent/12",
              invalid ? "border-danger" : "border-line-strong"
            )}
          />
          <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-faint" />
        </div>
      )}
      {open && (
        <ul className="absolute inset-x-0 top-full z-40 mt-1 max-h-64 overflow-auto rounded-md border border-line bg-surface p-1 shadow-pop">
          {results.isPending ? (
            <li className="px-3 py-2 text-[0.8125rem] text-muted">Loading…</li>
          ) : rows.length === 0 ? (
            <li className="px-3 py-2 text-[0.8125rem] text-muted">{includeCandidates ? "No candidates or employees match." : "No current employees match."}</li>
          ) : (
            rows.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(r.id, r.full_name);
                    setLabel(r.full_name);
                    setOpen(false);
                    setQ("");
                  }}
                  className="flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-left hover:bg-paper"
                >
                  <Avatar name={r.full_name} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.8125rem] font-medium">{r.full_name}</span>
                    <span className="block truncate text-xs text-muted">{[r.designation_name, r.employee_code || (r.status === "candidate" ? "Candidate" : null)].filter(Boolean).join(" · ")}</span>
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
