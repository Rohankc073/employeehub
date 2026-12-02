import { useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FilePlus2, FileSignature, FileText, Plus, Sparkles, Upload } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useOpenParam } from "@/lib/useOpenParam";
import { formatDate } from "@/lib/format";
import { companyPath } from "@/lib/activeCompany";
import { useListParams } from "@/lib/useListParams";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Pagination, SearchInput } from "@/components/ui/ListControls";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/States";
import { Td, Th } from "@/components/ui/Table";
import { CreateLetterSheet, ImportTemplateSheet, useOfferMeta } from "./OfferSheets";
import "@/components/editor/letter.css";

function LettersTab({ company }) {
  const navigate = useNavigate();
  const [params, update] = useListParams({ page: 1, q: "", status: "all", view: "letters" });
  const [creating, setCreating] = useState(false);
  useOpenParam((v) => v === "letter" && setCreating(true));
  const list = useQuery({
    queryKey: ["offer-letters", company.id, params],
    queryFn: ({ signal }) => api.get(`/companies/${company.id}/offer-letters`, { query: { page: params.page, q: params.q, status: params.status, pageSize: 25 }, signal }),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];

  return (
    <>
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <SearchInput value={params.q} onChange={(q) => update({ q })} placeholder="Search person or letter" className="sm:max-w-xs sm:flex-1" />
        <select
          value={params.status}
          onChange={(e) => update({ status: e.target.value })}
          aria-label="Filter by status"
          className="select-chevron h-10 cursor-pointer rounded-lg border border-line-strong bg-surface px-3 text-sm outline-none focus:border-accent sm:w-40"
        >
          <option value="all">All letters</option>
          <option value="draft">Drafts</option>
          <option value="issued">Issued</option>
        </select>
        <Button className="sm:ml-auto" onClick={() => setCreating(true)}>
          <FilePlus2 className="size-4" aria-hidden />
          New letter
        </Button>
      </div>

      {list.isPending ? (
        <PageLoader label="Loading letters" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={list.refetch} />
      ) : rows.length === 0 ? (
        <div className="p-4 pt-0">
          <EmptyState icon={FileSignature} title={params.q || params.status !== "all" ? "No letters match" : "No offer letters yet"} action={<Button onClick={() => setCreating(true)}>New letter</Button>}>
            Make a template from one of your letters first, then create letters for candidates from it.
          </EmptyState>
        </div>
      ) : (
        <div className="border-t border-line">
          <div className="relative overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr>
                  <Th>For</Th>
                  <Th className="hidden md:table-cell">Template</Th>
                  <Th className="hidden sm:table-cell">Updated</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => (
                  <tr key={l.id} onClick={() => navigate(companyPath(company.id, `offer-letters/${l.id}`))} className="cursor-pointer hover:bg-accent-soft/40">
                    <Td>
                      <div className="flex items-center gap-3">
                        <Avatar name={l.full_name} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate font-medium">{l.full_name}</p>
                          {/* The default title is "Template – Name", which the other columns already show. */}
                          {!(l.template_name && l.title?.startsWith(l.template_name) && l.title.includes(l.full_name)) && <p className="truncate text-xs text-muted">{l.title}</p>}
                        </div>
                      </div>
                    </Td>
                    <Td className="hidden text-muted md:table-cell">{l.template_name ?? "—"}</Td>
                    <Td className="hidden text-muted sm:table-cell">{formatDate(l.issued_at ?? l.updated_at)}</Td>
                    <Td>{l.status === "issued" ? <Badge tone="ok">Issued</Badge> : <Badge tone="warn">Draft</Badge>}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 pb-4">
            <Pagination meta={list.data.meta} onPage={(page) => update({ page })} />
          </div>
        </div>
      )}
      <CreateLetterSheet open={creating} onClose={() => setCreating(false)} companyId={company.id} />
    </>
  );
}

function TemplatesTab({ company }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [importing, setImporting] = useState(false);
  const meta = useOfferMeta(company.id);
  const templates = useQuery({ queryKey: ["offer-templates", company.id], queryFn: () => api.get(`/companies/${company.id}/offer-templates`) });
  const blank = useMutation({
    mutationFn: () => api.post(`/companies/${company.id}/offer-templates`, { name: "New template" }),
    onSuccess: ({ data }) => {
      qc.invalidateQueries({ queryKey: ["offer-templates", company.id] });
      navigate(companyPath(company.id, `offer-letters/templates/${data.id}`));
    },
    onError: (err) => toast.error(err.message),
  });
  const rows = templates.data?.data ?? [];

  return (
    <>
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <p className="flex items-center gap-2 text-[0.8125rem] text-muted">
          <Sparkles className={cn("size-4", meta.data?.data?.ai_enabled ? "text-accent" : "text-faint")} aria-hidden />
          {meta.data?.data?.ai_enabled ? "AI field detection is on." : "AI is off: fields are found with built-in rules. Add a Gemini key to switch it on."}
        </p>
        <div className="flex gap-2 sm:ml-auto">
          <Button variant="secondary" onClick={() => blank.mutate()} loading={blank.isPending}>
            <Plus className="size-4" aria-hidden />
            Blank
          </Button>
          <Button onClick={() => setImporting(true)}>
            <Upload className="size-4" aria-hidden />
            Upload a letter
          </Button>
        </div>
      </div>

      {templates.isPending ? (
        <PageLoader label="Loading templates" />
      ) : templates.isError ? (
        <ErrorState error={templates.error} onRetry={templates.refetch} />
      ) : rows.length === 0 ? (
        <div className="p-4 pt-0">
          <EmptyState icon={FileText} title="No templates yet" action={<Button onClick={() => setImporting(true)}>Upload a letter</Button>}>
            Upload an offer letter you've sent before, one per position. It becomes a reusable template with fields.
          </EmptyState>
        </div>
      ) : (
        <ul className="grid gap-3 border-t border-line p-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((t) => (
            <li key={t.id}>
              <Link
                to={companyPath(company.id, `offer-letters/templates/${t.id}`)}
                className="flex h-full flex-col gap-3 rounded-lg border border-line p-4 transition-all hover:border-accent/40 hover:shadow-pop"
              >
                <div className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                    <FileText className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[0.8125rem] font-semibold">{t.name}</p>
                    <p className="text-xs text-muted">
                      {t.fields.length} field{t.fields.length === 1 ? "" : "s"} · {t.letter_count} letter{Number(t.letter_count) === 1 ? "" : "s"}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {t.fields.slice(0, 5).map((f) => (
                    <span key={f.key} className="field-chip">
                      {f.label}
                    </span>
                  ))}
                  {t.fields.length > 5 && <span className="text-xs text-muted">+{t.fields.length - 5}</span>}
                </div>
                <p className="mt-auto text-xs text-faint">
                  {t.has_header ? "On letterhead" : "No letterhead yet"} · edited {formatDate(t.updated_at)}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <ImportTemplateSheet open={importing} onClose={() => setImporting(false)} companyId={company.id} />
    </>
  );
}

export default function OfferLettersPage() {
  const { company } = useOutletContext();
  const [params, update] = useListParams({ view: "letters" });

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-xl font-semibold">Offer letters</h1>
        <p className="mt-0.5 text-[0.8125rem] text-muted">Templates for each position, and the letters made from them.</p>
      </div>
      <div className="rounded-xl border border-line bg-surface shadow-card">
        <div className="flex gap-6 border-b border-line px-4" role="tablist">
          {[
            ["letters", "Letters"],
            ["templates", "Templates"],
          ].map(([v, label]) => (
            <button
              key={v}
              role="tab"
              aria-selected={params.view === v}
              onClick={() => update({ view: v })}
              className={cn("-mb-px border-b-2 py-3 text-[0.8125rem] font-medium transition-colors", params.view === v ? "border-accent text-accent" : "border-transparent text-muted hover:text-ink")}
            >
              {label}
            </button>
          ))}
        </div>
        {params.view === "templates" ? <TemplatesTab company={company} /> : <LettersTab company={company} />}
      </div>
    </div>
  );
}
