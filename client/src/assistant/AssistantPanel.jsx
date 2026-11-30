import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowUp, Building2, Loader2, Mail, Package, Phone, RotateCcw, Sparkles, X } from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { companyPath, useActiveCompany } from "@/lib/activeCompany";
import { formatDate } from "@/lib/format";
import { formatMoney, STATUS } from "@/lib/employees";
import { assetName, identifierOf } from "@/lib/assets";
import { countryName, flagOf } from "@/lib/countries";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { CompanyTab } from "@/components/ui/CompanyTab";
import { AssetIcon } from "@/pages/company/assets/AssetSheets";
import { useAssistant } from "./AssistantProvider";

const SUGGESTIONS = ["What is the salary of Rohan?", "Who has a Dell laptop?", "Who joined this month?", "Candidates joining next month", "Indian employees", "Company overview"];

function PersonCard({ p, go }) {
  const st = STATUS[p.status] ?? STATUS.active;
  return (
    <button type="button" onClick={() => go(p.company_id, `employees/${p.id}`)} className="w-full rounded-xl border border-line bg-surface p-3 text-left transition-colors hover:border-accent/50 hover:bg-accent-soft/30">
      <div className="flex items-start gap-3">
        <Avatar name={p.full_name} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-[13px] font-semibold">{p.full_name}</span>
            <Badge tone={st.tone}>{st.label}</Badge>
          </div>
          <p className="truncate text-xs text-muted">{[p.designation, p.department].filter(Boolean).join(" · ") || "No designation"}</p>
        </div>
        <CompanyTab company={{ code: p.company_code, color: p.company_color }} />
      </div>
      <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
        <div>
          <dt className="text-faint">Monthly salary</dt>
          <dd className="font-semibold">{p.monthly_salary ? formatMoney(p.monthly_salary) : "—"}</dd>
        </div>
        <div>
          <dt className="text-faint">{p.status === "candidate" ? "Expected joining" : "Joined"}</dt>
          <dd className="font-medium">{formatDate(p.joining_date ?? p.expected_joining_date)}</dd>
        </div>
        {p.employee_code && (
          <div>
            <dt className="text-faint">Employee ID</dt>
            <dd className="font-mono font-medium">{p.employee_code}</dd>
          </div>
        )}
        {p.nationality && (
          <div>
            <dt className="text-faint">Nationality</dt>
            <dd className="font-medium">
              {flagOf(p.nationality)} {countryName(p.nationality)}
            </dd>
          </div>
        )}
      </dl>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
        {p.phone && (
          <span className="inline-flex items-center gap-1">
            <Phone className="size-3" aria-hidden />
            {p.phone}
          </span>
        )}
        {(p.work_email || p.personal_email) && (
          <span className="inline-flex min-w-0 items-center gap-1">
            <Mail className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{p.work_email || p.personal_email}</span>
          </span>
        )}
        {Number(p.assets_held) > 0 && (
          <span className="inline-flex items-center gap-1">
            <Package className="size-3" aria-hidden />
            {p.assets_held} asset{Number(p.assets_held) === 1 ? "" : "s"}
          </span>
        )}
      </div>
    </button>
  );
}

function AssetCard({ a, go }) {
  const ident = identifierOf(a);
  return (
    <button type="button" onClick={() => go(a.company_id, `assets/${a.id}`)} className="flex w-full items-center gap-3 rounded-xl border border-line bg-surface p-3 text-left hover:border-accent/50 hover:bg-accent-soft/30">
      <AssetIcon type={a.type} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-semibold">{assetName(a)}</p>
        <p className="truncate font-mono text-[11px] text-muted">
          {a.asset_tag}
          {ident ? ` · ${ident.value}` : ""}
        </p>
      </div>
      <div className="text-right text-xs">
        {a.holder_name ? (
          <>
            <p className="font-medium">{a.holder_name}</p>
            <p className="text-faint">since {formatDate(a.assigned_on)}</p>
          </>
        ) : (
          <Badge>{a.status === "lost" ? "Not returned" : "Returned"}</Badge>
        )}
      </div>
    </button>
  );
}

function CompanyCard({ c }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <p className="flex items-center gap-2 text-[13px] font-semibold">
        <Building2 className="size-4 text-faint" aria-hidden />
        {c.name}
      </p>
      <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
        {[
          ["Employees", c.employees],
          ["Candidates", c.candidates],
          ["Leaving", c.leaving],
        ].map(([l, v]) => (
          <div key={l}>
            <dt className="text-faint">{l}</dt>
            <dd className="text-base font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1.5 text-xs text-muted">Monthly salaries: {formatMoney(c.monthly_payroll_aed ?? 0)}</p>
    </div>
  );
}

function Message({ m, go }) {
  if (m.role === "user") {
    return <div className="ml-10 self-end rounded-2xl rounded-br-sm bg-accent px-3.5 py-2 text-[13px] text-white">{m.text}</div>;
  }
  const people = m.cards?.people ?? [];
  const assets = m.cards?.assets ?? [];
  const companies = m.cards?.companies ?? [];
  return (
    <div className="flex flex-col gap-2">
      <div className={cn("mr-6 rounded-2xl rounded-bl-sm px-3.5 py-2 text-[13px] whitespace-pre-line", m.error ? "bg-danger-soft text-danger" : "bg-paper text-ink")}>{m.text}</div>
      {m.notice && <p className="text-[11px] text-warn">{m.notice}</p>}
      {people.map((p) => (
        <PersonCard key={`p${p.id}`} p={p} go={go} />
      ))}
      {assets.map((a) => (
        <AssetCard key={`a${a.id}`} a={a} go={go} />
      ))}
      {companies.map((c) => (
        <CompanyCard key={`c${c.id}`} c={c} />
      ))}
    </div>
  );
}

export function AssistantPanel() {
  const { open, setOpen, messages, ask, busy, clear, aiEnabled } = useAssistant();
  const { setCompanyId } = useActiveCompany();
  const { companies } = useAuth();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const listRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);
  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 50);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const esc = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, setOpen]);

  const go = (companyId, path) => {
    if (!companies.some((c) => c.id === companyId)) return;
    setCompanyId(companyId);
    navigate(companyPath(companyId, path));
  };
  const submit = (e) => {
    e?.preventDefault();
    if (!text.trim()) return;
    ask(text);
    setText("");
  };

  return (
    <aside
      aria-label="Ask AI"
      aria-hidden={!open}
      className={cn(
        "fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-line bg-surface transition-[translate,visibility,box-shadow] duration-200",
        open ? "visible translate-x-0 shadow-pop" : "pointer-events-none invisible translate-x-full shadow-none"
      )}
    >
      <header className="flex items-center gap-2 border-b border-line px-4 py-3">
        <span className="flex size-8 items-center justify-center rounded-lg bg-accent-soft text-accent">
          <Sparkles className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Ask AI</h2>
          <p className="text-[11px] text-muted">{aiEnabled ? "AI answers from your companies' records" : "Search mode · add a Gemini key for AI answers"}</p>
        </div>
        {messages.length > 0 && (
          <button type="button" onClick={clear} className="rounded-md p-1.5 text-muted hover:bg-paper hover:text-ink" aria-label="New conversation" title="New conversation">
            <RotateCcw className="size-4" />
          </button>
        )}
        <button type="button" onClick={() => setOpen(false)} className="rounded-md p-1.5 text-muted hover:bg-paper hover:text-ink" aria-label="Close">
          <X className="size-4" />
        </button>
      </header>

      <div ref={listRef} className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4" aria-live="polite">
        {messages.length === 0 ? (
          <div className="my-auto flex flex-col items-center gap-4 text-center">
            <p className="max-w-xs text-[13px] text-muted">Ask about anyone in your companies: salary, joining date, contact details, assets, who is leaving.</p>
            <div className="flex flex-wrap justify-center gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border border-line-strong px-3 py-1.5 text-xs text-ink hover:border-accent hover:bg-accent-soft">
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m, i) => <Message key={i} m={m} go={go} />)
        )}
        {busy && (
          <p className="flex items-center gap-2 text-xs text-muted">
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
            {aiEnabled ? "Looking through your records…" : "Searching…"}
          </p>
        )}
      </div>

      <form onSubmit={submit} className="border-t border-line p-3">
        <div className="flex items-end gap-2 rounded-xl border border-line-strong bg-surface px-3 py-2 focus-within:border-accent focus-within:ring-3 focus-within:ring-accent/12">
          <textarea
            ref={inputRef}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) submit(e);
            }}
            maxLength={1000}
            placeholder="e.g. What is the salary of Rohan?"
            aria-label="Your question"
            className="max-h-32 min-h-6 flex-1 resize-none bg-transparent text-[13px] outline-none placeholder:text-faint"
          />
          <button type="submit" disabled={!text.trim() || busy} className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent text-white disabled:bg-accent/40" aria-label="Ask">
            <ArrowUp className="size-4" />
          </button>
        </div>
      </form>
    </aside>
  );
}
