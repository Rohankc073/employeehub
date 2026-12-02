import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ChevronLeft, Download, Eye, FileCheck2, PencilLine, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { companyPath } from "@/lib/activeCompany";
import { computeValues, describeFormula, fillLetter, formatFieldValue } from "@/lib/letters";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Field, Input } from "@/components/ui/Field";
import { ErrorState, PageLoader } from "@/components/ui/States";
import { LetterEditor } from "@/components/editor/LetterEditor";
import "@/components/editor/letter.css";
import NotFoundPage from "@/pages/NotFoundPage";

function LetterPreview({ html, header, footer, marginMm, fontPt }) {
  return (
    <div className="overflow-auto rounded-lg border border-line bg-[#eceef3] px-3 py-6 shadow-card sm:px-6">
      <div className="letter-page mx-auto" style={{ "--letter-margin": `${marginMm}mm`, "--letter-font": `${fontPt}pt` }}>
        {header && <img src={header.src} alt="Letterhead" className="letter-band" style={{ height: `${header.mm}mm` }} />}
        <div className="letter-preview-body" dangerouslySetInnerHTML={{ __html: html }} />
        {footer && <img src={footer.src} alt="Letter footer" className="letter-band mt-auto" style={{ height: `${footer.mm}mm` }} />}
      </div>
    </div>
  );
}

export default function LetterPage() {
  const { company } = useOutletContext();
  const { letterId } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const base = `/companies/${company.id}/offer-letters/${letterId}`;
  const key = ["offer-letter", company.id, letterId];

  const query = useQuery({ queryKey: key, queryFn: () => api.get(base), refetchOnWindowFocus: false });
  const [values, setValues] = useState(null);
  const [saveState, setSaveState] = useState("saved"); // saved | pending | saving
  const [editingFull, setEditingFull] = useState(false);
  const [fullHtml, setFullHtml] = useState("");
  const [confirmIssue, setConfirmIssue] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const timer = useRef(null);

  const letter = query.data?.data;
  useEffect(() => {
    if (letter && values === null) setValues(letter.values);
  }, [letter, values]);

  const patch = useMutation({
    mutationFn: (body) => api.patch(base, body),
    onSuccess: (res) => {
      qc.setQueryData(key, res);
      setSaveState("saved");
    },
    onError: (err) => {
      setSaveState("pending");
      toast.error(err.message);
    },
  });

  // Save field values shortly after typing stops.
  const setValue = (k, v) => {
    const next = { ...values, [k]: v };
    setValues(next);
    setSaveState("pending");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setSaveState("saving");
      patch.mutate({ values: next });
    }, 600);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const issue = useMutation({
    mutationFn: async () => {
      clearTimeout(timer.current);
      if (saveState !== "saved") await api.patch(base, { values });
      return api.post(`${base}/issue`);
    },
    onSuccess: (res) => {
      qc.setQueryData(key, res);
      qc.invalidateQueries({ queryKey: ["offer-letters", company.id] });
      qc.invalidateQueries({ queryKey: ["documents", res.data.employee_id] });
      setConfirmIssue(false);
      toast.success("Offer letter issued and saved to their documents");
    },
    onError: (err) => {
      setConfirmIssue(false);
      toast.error(err.message);
    },
  });

  const remove = useMutation({
    mutationFn: () => api.delete(base),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["offer-letters", company.id] });
      toast.success("Draft deleted");
      navigate(companyPath(company.id, "offer-letters"));
    },
    onError: (err) => toast.error(err.message),
  });

  const previewHtml = useMemo(() => {
    if (!letter || !values) return "";
    return letter.custom_html ?? fillLetter(letter.body_html, letter.fields, values, { highlight: true });
  }, [letter, values]);

  if (query.isPending || (letter && values === null)) return <PageLoader label="Opening letter" />;
  if (query.isError) return query.error.status === 404 ? <NotFoundPage /> : <ErrorState error={query.error} onRetry={query.refetch} />;

  const issued = letter.status === "issued";
  const hand = Boolean(letter.custom_html) && !issued;
  const header = letter.has_header ? { src: `/api${base}/letterhead/header`, mm: letter.header_height_mm } : null;
  const footer = letter.has_footer ? { src: `/api${base}/letterhead/footer`, mm: letter.footer_height_mm } : null;
  const typed = letter.fields.filter((f) => !f.formula);
  const calculated = letter.fields.filter((f) => f.formula);
  const computed = computeValues(letter.fields, values);
  const empty = typed.filter((f) => values[f.key] === "" || values[f.key] == null);
  const layout = { marginMm: Number(letter.margin_mm), fontPt: Number(letter.font_size_pt) };
  const docUrl = letter.document_id ? `/api/companies/${company.id}/employees/${letter.employee_id}/documents/${letter.document_id}/download` : null;

  const startFullEdit = () => {
    setFullHtml(letter.custom_html ?? fillLetter(letter.body_html, letter.fields, values));
    setEditingFull(true);
  };

  return (
    <div>
      <Link to={companyPath(company.id, "offer-letters")} className="mb-4 inline-flex items-center gap-1 text-[0.8125rem] font-medium text-muted hover:text-accent">
        <ChevronLeft className="size-4" aria-hidden />
        Offer letters
      </Link>

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-xl font-semibold">{letter.title}</h1>
            {issued ? <Badge tone="ok">Issued {formatDate(letter.issued_at)}</Badge> : <Badge tone="warn">Draft</Badge>}
          </div>
          <p className="mt-0.5 text-[0.8125rem] text-muted">
            For{" "}
            <Link to={companyPath(company.id, `employees/${letter.employee_id}?tab=documents`)} className="font-medium text-ink hover:text-accent">
              {letter.employee.full_name}
            </Link>
            {!issued && <span className="ml-2 text-xs text-faint">{saveState === "saved" ? "All changes saved" : saveState === "saving" ? "Saving…" : "Unsaved"}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {issued ? (
            docUrl && (
              <Button onClick={() => (window.location.href = docUrl)}>
                <Download className="size-4" aria-hidden />
                Download PDF
              </Button>
            )
          ) : editingFull ? (
            <>
              <Button variant="secondary" onClick={() => setEditingFull(false)}>
                Cancel
              </Button>
              <Button
                loading={patch.isPending}
                onClick={() =>
                  patch.mutate(
                    { custom_html: fullHtml },
                    {
                      onSuccess: () => {
                        setEditingFull(false);
                        toast.success("Letter saved");
                      },
                    }
                  )
                }
              >
                Save letter
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)} aria-label="Delete draft" title="Delete draft">
                <Trash2 className="size-4" />
              </Button>
              <Button variant="secondary" onClick={() => window.open(`/api${base}/preview.pdf`, "_blank", "noopener")}>
                <Eye className="size-4" aria-hidden />
                Preview PDF
              </Button>
              <Button variant="secondary" onClick={startFullEdit}>
                <PencilLine className="size-4" aria-hidden />
                Edit full letter
              </Button>
              <Button onClick={() => setConfirmIssue(true)}>
                <FileCheck2 className="size-4" aria-hidden />
                Issue PDF
              </Button>
            </>
          )}
        </div>
      </div>

      {issued && (
        <div className="mb-5 flex items-center gap-3 rounded-lg border border-ok/20 bg-ok-soft px-5 py-3 text-[0.8125rem] text-ok">
          <CheckCircle2 className="size-5 shrink-0" aria-hidden />
          <p className="flex-1">
            Issued and saved to {letter.employee.full_name}'s Documents as their offer letter. Issued letters can't be changed; start a new letter for a revised offer.
          </p>
        </div>
      )}
      {hand && !editingFull && (
        <div className="mb-5 flex flex-col gap-2 rounded-lg border border-info/20 bg-info-soft px-5 py-3 text-[0.8125rem] text-info sm:flex-row sm:items-center">
          <PencilLine className="size-4 shrink-0" aria-hidden />
          <p className="flex-1">This letter was edited by hand, so the fields on the left no longer change it.</p>
          <button type="button" onClick={() => setConfirmReset(true)} className="inline-flex items-center gap-1 font-medium hover:underline">
            <RotateCcw className="size-3.5" aria-hidden />
            Go back to the template wording
          </button>
        </div>
      )}

      {editingFull ? (
        <LetterEditor html={fullHtml} onChange={setFullHtml} withFields={false} header={header} footer={footer} {...layout} />
      ) : (
        <div className="grid gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
          {!issued && (
            <aside className="h-fit rounded-xl border border-line bg-surface shadow-card xl:sticky xl:top-20">
              <header className="border-b border-line px-4 py-3">
                <h2 className="text-sm font-semibold">Details in this letter</h2>
                <p className="mt-0.5 text-xs text-muted">Filled from {letter.employee.full_name}'s profile where possible.</p>
              </header>
              {letter.fields.length === 0 ? (
                <p className="px-4 py-6 text-center text-[0.8125rem] text-muted">This template has no fields.</p>
              ) : (
                <div className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto px-4 py-4">
                  {typed.map((f) => (
                    <Field key={f.key} label={f.label}>
                      {(a) => (
                        <Input
                          {...a}
                          type={f.type === "date" ? "date" : "text"}
                          inputMode={f.type === "money" || f.type === "number" ? "decimal" : undefined}
                          placeholder={f.type === "money" ? "Amount in AED" : ""}
                          value={values[f.key] ?? ""}
                          disabled={hand}
                          onChange={(e) => setValue(f.key, e.target.value)}
                          className={values[f.key] === "" || values[f.key] == null ? "border-warn/60" : undefined}
                        />
                      )}
                    </Field>
                  ))}
                  {calculated.length > 0 && (
                    <div className="rounded-lg bg-paper px-3 py-3">
                      <p className="mb-2 text-[0.6875rem] font-semibold tracking-wider text-faint uppercase">Worked out for you</p>
                      <dl className="flex flex-col gap-2">
                        {calculated.map((f) => (
                          <div key={f.key}>
                            <dt className="text-xs text-muted">
                              {f.label} <span className="text-faint">· {describeFormula(f.formula, letter.fields)}</span>
                            </dt>
                            <dd className="text-[0.8125rem] font-medium">{formatFieldValue(f, computed[f.key]) ?? "—"}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}
                </div>
              )}
              {empty.length > 0 && !hand && (
                <p className="flex items-center gap-2 border-t border-line bg-warn-soft px-4 py-2.5 text-xs text-warn">
                  <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
                  {empty.length} empty. They'll show as a blank line.
                </p>
              )}
            </aside>
          )}
          <div className={issued ? "xl:col-span-2" : undefined}>
            <LetterPreview html={previewHtml} header={header} footer={footer} {...layout} />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmIssue}
        onClose={() => setConfirmIssue(false)}
        onConfirm={() => issue.mutate()}
        loading={issue.isPending}
        title="Issue this offer letter?"
        confirmLabel="Issue PDF"
      >
        A PDF on your letterhead is created and saved to {letter.employee.full_name}'s Documents. After this the letter is locked.
        {empty.length > 0 && !letter.custom_html && (
          <span className="mt-2 block font-medium text-warn">
            {empty.length} detail{empty.length === 1 ? " is" : "s are"} still empty: {empty.map((f) => f.label).join(", ")}.
          </span>
        )}
      </ConfirmDialog>
      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={() => remove.mutate()} loading={remove.isPending} title="Delete this draft?" confirmLabel="Delete draft" tone="danger">
        The draft is removed. The template isn't affected.
      </ConfirmDialog>
      <ConfirmDialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        onConfirm={() => patch.mutate({ custom_html: null }, { onSuccess: () => setConfirmReset(false) })}
        loading={patch.isPending}
        title="Go back to the template wording?"
        confirmLabel="Discard hand edits"
        tone="danger"
      >
        Your hand edits to this letter are discarded and the fields on the left apply again.
      </ConfirmDialog>
    </div>
  );
}
