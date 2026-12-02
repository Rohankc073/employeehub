import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, ChevronLeft, ImagePlus, Save, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { companyPath } from "@/lib/activeCompany";
import { FIELD_TYPES, describeFormula, isValidFormula, keyFromLabel } from "@/lib/letters";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Field";
import { Select } from "@/components/ui/FormFields";
import { ErrorState, PageLoader } from "@/components/ui/States";
import { LetterEditor, updateFieldChips } from "@/components/editor/LetterEditor";
import NotFoundPage from "@/pages/NotFoundPage";
import { useOfferMeta } from "./OfferSheets";

function LetterheadPicker({ label, which, template, companyId, onChanged }) {
  const base = `/companies/${companyId}/offer-templates/${template.id}/letterhead`;
  const has = which === "header" ? template.has_header : template.has_footer;
  const upload = useMutation({
    mutationFn: (file) => {
      const form = new FormData();
      form.append(which, file);
      return api.post(base, form);
    },
    onSuccess: ({ data }) => (onChanged(data), toast.success(`${label} updated`)),
    onError: (err) => toast.error(err.message),
  });
  const confirm = useConfirm();
  const remove = useMutation({
    mutationFn: () => api.delete(`${base}/${which}`),
    onSuccess: ({ data }) => onChanged(data),
    onError: (err) => toast.error(err.message),
  });
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-12 w-28 shrink-0 items-center justify-center overflow-hidden rounded-md border border-line bg-paper">
        {has ? <img src={`/api${base}/${which}?v=${template.updated_at}`} alt="" className="max-h-full max-w-full object-contain" /> : <ImagePlus className="size-5 text-faint" aria-hidden />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[0.8125rem] font-medium">{label}</p>
        <div className="flex gap-3 text-xs">
          <label className="cursor-pointer font-medium text-accent hover:underline">
            {upload.isPending ? "Uploading…" : has ? "Replace" : "Upload image"}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => e.target.files[0] && upload.mutate(e.target.files[0])} />
          </label>
          {has && (
            <button type="button" onClick={async () => (await confirm({ title: `Remove the ${label.toLowerCase()}?`, body: "New letters from this template won't show it. Letters already issued keep theirs.", confirmLabel: "Remove", tone: "danger" })) && remove.mutate()} className="text-muted hover:text-danger">
              Remove
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function TemplateEditorPage() {
  const { company } = useOutletContext();
  const { templateId } = useParams();
  const qc = useQueryClient();
  const meta = useOfferMeta(company.id);
  const editorRef = useRef(null);
  const base = `/companies/${company.id}/offer-templates/${templateId}`;

  const query = useQuery({ queryKey: ["offer-template", company.id, templateId], queryFn: () => api.get(base), refetchOnWindowFocus: false });
  const [draft, setDraft] = useState(null); // { name, body_html, fields, header_height_mm, footer_height_mm }
  const [dirty, setDirty] = useState(false);
  const [editorKey, setEditorKey] = useState(0);

  useEffect(() => {
    if (query.data && !draft) {
      const t = query.data.data;
      setDraft({
        name: t.name,
        body_html: t.body_html,
        fields: t.fields,
        header_height_mm: t.header_height_mm,
        footer_height_mm: t.footer_height_mm,
        margin_mm: Number(t.margin_mm),
        font_size_pt: Number(t.font_size_pt),
      });
    }
  }, [query.data, draft]);

  // Warn before closing the tab with unsaved changes.
  useEffect(() => {
    const warn = (e) => dirty && (e.preventDefault(), (e.returnValue = ""));
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const change = (patch) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };

  const save = useMutation({
    mutationFn: () => api.patch(base, { ...draft, fields: draft.fields.map(({ formula, ...f }) => (formula ? { ...f, formula } : f)) }),
    onSuccess: ({ data }) => {
      qc.setQueryData(["offer-template", company.id, templateId], { data });
      qc.invalidateQueries({ queryKey: ["offer-templates", company.id] });
      setDraft((d) => ({ ...d, fields: data.fields }));
      setDirty(false);
      toast.success("Template saved");
    },
    onError: (err) => toast.error(err.fields ? Object.values(err.fields)[0] : err.message),
  });

  const detect = useMutation({
    mutationFn: async () => {
      if (dirty) await api.patch(base, draft);
      return api.post(`${base}/detect`);
    },
    onSuccess: ({ data, meta: m }) => {
      setDraft((d) => ({ ...d, body_html: data.body_html, fields: data.fields }));
      setEditorKey((k) => k + 1);
      setDirty(true);
      toast.success(m.added ? `${m.added} more field${m.added === 1 ? "" : "s"} found. Review and save.` : "No new fields found.");
    },
    onError: (err) => toast.error(err.message),
  });

  const confirmArchive = useConfirm();
  const setStatus = useMutation({
    mutationFn: (status) => api.post(`${base}/status`, { status }),
    onSuccess: ({ data }) => {
      qc.setQueryData(["offer-template", company.id, templateId], { data });
      qc.invalidateQueries({ queryKey: ["offer-templates", company.id] });
      toast.success(data.status === "archived" ? "Template archived" : "Template restored");
    },
  });

  const sources = meta.data?.data?.sources ?? {};
  const sourceOptions = useMemo(() => Object.entries(sources).map(([value, label]) => ({ value, label })), [sources]);

  if (query.isPending || !draft) return <PageLoader label="Opening template" />;
  if (query.isError) return query.error.status === 404 ? <NotFoundPage /> : <ErrorState error={query.error} onRetry={query.refetch} />;
  const t = query.data.data;

  const updateField = (key, patch) => {
    change({ fields: draft.fields.map((f) => (f.key === key ? { ...f, ...patch } : f)) });
    if (patch.label !== undefined) updateFieldChips(editorRef.current, key, { label: patch.label });
  };
  const removeField = (key) => {
    updateFieldChips(editorRef.current, key, { remove: true });
    change({ fields: draft.fields.filter((f) => f.key !== key) });
  };
  const makeField = (text) => {
    const label = window.prompt("Name this field (what HR fills in each time):", text.length <= 40 ? text : "");
    if (!label?.trim()) return null;
    const key = keyFromLabel(label.trim(), draft.fields.map((f) => f.key));
    const type = /^(aed|dhs?)\s?[\d,]/i.test(text) || /[\d,]+\s?aed$/i.test(text) ? "money" : /\d{4}/.test(text) && /[a-z]{3}|\//i.test(text) ? "date" : "text";
    setDraft((d) => ({ ...d, fields: [...d.fields, { key, label: label.trim(), type, source: "manual" }] }));
    setDirty(true);
    return { key, label: label.trim() };
  };

  const headerSrc = t.has_header ? { src: `/api${base}/letterhead/header?v=${t.updated_at}`, mm: draft.header_height_mm } : null;
  const footerSrc = t.has_footer ? { src: `/api${base}/letterhead/footer?v=${t.updated_at}`, mm: draft.footer_height_mm } : null;

  return (
    <div>
      <Link to={`${companyPath(company.id, "offer-letters")}?view=templates`} className="mb-4 inline-flex items-center gap-1 text-[0.8125rem] font-medium text-muted hover:text-accent">
        <ChevronLeft className="size-4" aria-hidden />
        Templates
      </Link>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          value={draft.name}
          onChange={(e) => change({ name: e.target.value })}
          aria-label="Template name"
          maxLength={160}
          className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 -ml-2 text-xl font-semibold outline-none hover:border-line focus:border-accent focus:bg-surface"
        />
        <div className="flex items-center gap-2">
          {t.status === "archived" && <Badge>Archived</Badge>}
          {dirty && <span className="text-xs text-warn">Unsaved changes</span>}
          <Button variant="ghost" size="sm" onClick={async () => {
              if (t.status === "archived") return setStatus.mutate("active");
              const ok = await confirmArchive({ title: `Archive ${t.name}?`, body: "It won't be offered for new letters. Existing letters aren't affected, and you can restore it any time.", confirmLabel: "Archive" });
              if (ok) setStatus.mutate("archived");
            }} title={t.status === "archived" ? "Restore" : "Archive"}>
            {t.status === "archived" ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
          </Button>
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!dirty}>
            <Save className="size-4" aria-hidden />
            Save template
          </Button>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <LetterEditor
          key={editorKey}
          editorRef={editorRef}
          html={draft.body_html}
          onChange={(html) => change({ body_html: html })}
          fields={draft.fields}
          onMakeField={makeField}
          header={headerSrc}
          footer={footerSrc}
          marginMm={draft.margin_mm}
          fontPt={draft.font_size_pt}
        />

        <aside className="flex flex-col gap-5">
          <section className="rounded-xl border border-line bg-surface shadow-card">
            <header className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="text-sm font-semibold">Fields ({draft.fields.length})</h2>
              <Button variant="ghost" size="sm" onClick={() => detect.mutate()} loading={detect.isPending} className="-mr-2 text-accent hover:text-accent">
                <Sparkles className="size-3.5" aria-hidden />
                Find more
              </Button>
            </header>
            <p className="border-b border-line px-4 py-2.5 text-xs text-muted">
              Select text in the letter and press <strong>Make field</strong> to add one. "Fill from" pulls the value from the person's profile.
            </p>
            {draft.fields.length === 0 ? (
              <p className="px-4 py-6 text-center text-[0.8125rem] text-muted">No fields yet.</p>
            ) : (
              <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
                {draft.fields.map((f) => (
                  <li key={f.key} className="flex flex-col gap-2 px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Input value={f.label} onChange={(e) => updateField(f.key, { label: e.target.value })} aria-label="Field name" className="h-8 font-medium" maxLength={80} />
                      <button type="button" onClick={() => removeField(f.key)} className="rounded-md p-1.5 text-faint hover:bg-danger-soft hover:text-danger" aria-label={`Remove ${f.label}`} title="Remove field (keeps the text)">
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                    {f.formula !== undefined && f.formula !== null ? (
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-info-soft px-1.5 py-0.5 text-[0.6875rem] font-semibold text-info">Calculated</span>
                          <span className="truncate text-xs text-muted">{isValidFormula(f.formula) ? describeFormula(f.formula, draft.fields) : "Check the formula"}</span>
                          <button type="button" onClick={() => updateField(f.key, { formula: undefined })} className="ml-auto text-[0.6875rem] text-muted hover:text-ink">
                            Type it instead
                          </button>
                        </div>
                        <Input
                          value={f.formula}
                          onChange={(e) => updateField(f.key, { formula: e.target.value })}
                          aria-label="Formula"
                          className={`h-8 font-mono text-xs ${isValidFormula(f.formula) ? "" : "border-danger"}`}
                          placeholder="basic_salary*12 or words(monthly_salary)"
                        />
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-2 gap-2">
                          <Select value={f.type} onChange={(e) => updateField(f.key, { type: e.target.value })} options={FIELD_TYPES} placeholder="Type" aria-label="Type" className="h-8 text-[0.8125rem]" />
                          <Select
                            value={f.source}
                            onChange={(e) => updateField(f.key, { source: e.target.value || "manual" })}
                            options={sourceOptions}
                            placeholder="Fill from"
                            aria-label="Fill from"
                            className="h-8 text-[0.8125rem]"
                          />
                        </div>
                        {(f.type === "money" || f.type === "number") && (
                          <button type="button" onClick={() => updateField(f.key, { formula: "" })} className="self-start text-[0.6875rem] font-medium text-accent hover:underline">
                            Calculate from other fields
                          </button>
                        )}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-line bg-surface shadow-card">
            <header className="border-b border-line px-4 py-3">
              <h2 className="text-sm font-semibold">Letterhead</h2>
            </header>
            <div className="flex flex-col gap-4 px-4 py-4">
              <LetterheadPicker label="Top" which="header" template={t} companyId={company.id} onChanged={(data) => qc.setQueryData(["offer-template", company.id, templateId], { data })} />
              <LetterheadPicker label="Bottom (optional)" which="footer" template={t} companyId={company.id} onChanged={(data) => qc.setQueryData(["offer-template", company.id, templateId], { data })} />
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-muted">
                  Side margins (mm)
                  <Input type="number" min={8} max={40} step={0.5} value={draft.margin_mm} onChange={(e) => change({ margin_mm: Number(e.target.value) })} className="mt-1 h-8" />
                </label>
                <label className="text-xs text-muted">
                  Text size (pt)
                  <Input type="number" min={8} max={16} step={0.5} value={draft.font_size_pt} onChange={(e) => change({ font_size_pt: Number(e.target.value) })} className="mt-1 h-8" />
                </label>
                <label className="text-xs text-muted">
                  Top height (mm)
                  <Input type="number" min={10} max={80} value={draft.header_height_mm} onChange={(e) => change({ header_height_mm: Number(e.target.value) })} className="mt-1 h-8" />
                </label>
                <label className="text-xs text-muted">
                  Bottom height (mm)
                  <Input type="number" min={5} max={60} value={draft.footer_height_mm} onChange={(e) => change({ footer_height_mm: Number(e.target.value) })} className="mt-1 h-8" />
                </label>
              </div>
            </div>
          </section>

          {t.source_file_name && (
            <p className="px-1 text-xs text-faint">
              Made from {t.source_file_name}
              {t.detected_by === "ai" ? " · fields found by AI" : t.detected_by === "rules" ? " · fields found by rules" : ""}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
