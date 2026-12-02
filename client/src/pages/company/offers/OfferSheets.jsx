import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, ImagePlus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { applyServerErrors } from "@/lib/form";
import { companyPath } from "@/lib/activeCompany";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { EmployeePicker } from "../EmployeePicker";

export function useOfferMeta(companyId) {
  return useQuery({ queryKey: ["offer-meta", companyId], queryFn: () => api.get(`/companies/${companyId}/offer-templates/meta`), staleTime: 10 * 60_000 });
}

function FilePick({ label, hint, accept, file, onFile, icon: Icon, required }) {
  const [dragging, setDragging] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[0.8125rem] font-medium text-muted">
        {label}
        {required && <span className="text-danger"> *</span>}
      </span>
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]);
        }}
        className={cn(
          "flex cursor-pointer items-center gap-3 rounded-lg border-2 border-dashed px-4 py-4 transition-colors",
          dragging ? "border-accent bg-accent-soft" : file ? "border-ok/40 bg-ok-soft/50" : "border-line-strong hover:border-accent hover:bg-accent-soft/40"
        )}
      >
        <Icon className={cn("size-6 shrink-0", file ? "text-ok" : "text-accent")} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.8125rem] font-medium">{file ? file.name : "Drop a file or click to choose"}</span>
          <span className="block text-xs text-muted">{hint}</span>
        </span>
        <input type="file" accept={accept} className="sr-only" onChange={(e) => e.target.files[0] && onFile(e.target.files[0])} />
      </label>
    </div>
  );
}

/** Upload a real offer letter (+ letterhead) and turn it into a template. */
export function ImportTemplateSheet({ open, onClose, companyId }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const meta = useOfferMeta(companyId);
  const [file, setFile] = useState(null);
  const [header, setHeader] = useState(null);
  const [footer, setFooter] = useState(null);
  const { register, handleSubmit, reset, setError, formState } = useForm();

  useEffect(() => {
    if (!open) return;
    reset({ name: "" });
    setFile(null);
    setHeader(null);
    setFooter(null);
  }, [open, reset]);

  const importIt = useMutation({
    mutationFn: (v) => {
      const form = new FormData();
      form.append("name", v.name);
      form.append("file", file);
      if (header) form.append("header", header);
      if (footer) form.append("footer", footer);
      return api.post(`/companies/${companyId}/offer-templates/import`, form);
    },
    onSuccess: ({ data, meta: m }) => {
      qc.invalidateQueries({ queryKey: ["offer-templates", companyId] });
      toast.success(`${data.name} is ready. ${m.found} field${m.found === 1 ? "" : "s"} found${m.detected_by === "ai" ? " by AI" : ""}${m.letterhead_from_file ? ", letterhead taken from the PDF" : ""}.`);
      if (m.notice) toast.info(m.notice, { duration: 8000 });
      onClose();
      navigate(companyPath(companyId, `offer-letters/templates/${data.id}`));
    },
    onError: (err) => {
      if (!applyServerErrors(err, setError)) toast.error(err.message);
    },
  });

  const ai = meta.data?.data?.ai_enabled;

  return (
    <Sheet
      open={open}
      onClose={() => !importIt.isPending && onClose()}
      width="max-w-xl"
      title="New template from a letter"
      description="Upload an offer letter you've already sent. Its wording and layout are kept; the parts that change per person become fields."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={importIt.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="import-form" loading={importIt.isPending} disabled={!file}>
            {importIt.isPending ? "Reading the letter…" : "Create template"}
          </Button>
        </>
      }
    >
      <form id="import-form" onSubmit={handleSubmit((v) => importIt.mutate(v))} noValidate className="flex flex-col gap-6">
        <Field label="Template name" required hint="Usually the position, e.g. Sales Executive offer" error={formState.errors.name?.message}>
          {(a) => <Input {...a} autoFocus placeholder="e.g. Sales Executive offer" {...register("name")} />}
        </Field>

        <FilePick label="Offer letter" required icon={FileText} accept=".docx,.pdf" file={file} onFile={setFile} hint="PDF (with your letterhead) or Word (.docx)" />

        <div className={cn("flex gap-3 rounded-lg px-4 py-3 text-[0.8125rem]", ai ? "bg-accent-soft text-accent" : "bg-paper text-muted")}>
          <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>
            {ai
              ? "AI will read the letter and find the name, position, salary, dates and other details that change."
              : "AI isn't switched on yet, so common details (name, position, AED amounts, dates) are found with built-in rules. You can add any field yourself afterwards."}
          </p>
        </div>

        <p className="-mb-3 text-xs text-muted">
          {file && /\.pdf$/i.test(file.name)
            ? "Your PDF's letterhead (logo at the top, address at the bottom) is used automatically. Only add images here to replace it."
            : "From a PDF the letterhead is taken automatically. For a Word file, add the letterhead as an image."}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FilePick label="Letterhead (top)" icon={ImagePlus} accept="image/png,image/jpeg,image/webp" file={header} onFile={setHeader} hint="PNG or JPG, full page width" />
          <FilePick label="Footer (optional)" icon={ImagePlus} accept="image/png,image/jpeg,image/webp" file={footer} onFile={setFooter} hint="Address strip, stamp…" />
        </div>
      </form>
    </Sheet>
  );
}

/** Start a letter: pick the template (and the person, unless given). */
export function CreateLetterSheet({ open, onClose, companyId, employee }) {
  const navigate = useNavigate();
  const [templateId, setTemplateId] = useState(null);
  const [personId, setPersonId] = useState(null);
  const templates = useQuery({ queryKey: ["offer-templates", companyId, "active"], queryFn: () => api.get(`/companies/${companyId}/offer-templates`), enabled: open });

  useEffect(() => {
    if (open) {
      setTemplateId(null);
      setPersonId(employee?.id ?? null);
    }
  }, [open, employee]);

  const create = useMutation({
    mutationFn: () => api.post(`/companies/${companyId}/offer-letters`, { employee_id: personId, template_id: templateId }),
    onSuccess: ({ data }) => {
      onClose();
      navigate(companyPath(companyId, `offer-letters/${data.id}`));
    },
    onError: (err) => toast.error(err.fields ? Object.values(err.fields)[0] : err.message),
  });

  const list = templates.data?.data ?? [];

  return (
    <Sheet
      open={open}
      onClose={() => !create.isPending && onClose()}
      width="max-w-lg"
      title={employee ? `Offer letter for ${employee.full_name}` : "New offer letter"}
      description="Details from their profile are filled in for you. You can change anything before issuing."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={create.isPending}>
            Cancel
          </Button>
          <Button onClick={() => create.mutate()} loading={create.isPending} disabled={!templateId || !personId}>
            Continue
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {!employee && (
          <Field label="For" required>
            {() => <EmployeePicker companyId={companyId} value={personId} onChange={(id) => setPersonId(id)} placeholder="Search candidates or employees" includeCandidates />}
          </Field>
        )}
        <div className="flex flex-col gap-1.5">
          <span className="text-[0.8125rem] font-medium text-muted">
            Template <span className="text-danger">*</span>
          </span>
          {templates.isPending ? (
            <p className="text-[0.8125rem] text-muted">Loading templates…</p>
          ) : list.length === 0 ? (
            <p className="rounded-lg bg-warn-soft px-3 py-2.5 text-[0.8125rem] text-warn">No templates yet. Create one from Offer letters → Templates.</p>
          ) : (
            <ul className="flex flex-col gap-2" role="radiogroup" aria-label="Template">
              {list.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={templateId === t.id}
                    onClick={() => setTemplateId(t.id)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left transition-colors",
                      templateId === t.id ? "border-accent bg-accent-soft" : "border-line-strong hover:border-accent/50"
                    )}
                  >
                    <FileText className={cn("size-5 shrink-0", templateId === t.id ? "text-accent" : "text-faint")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.8125rem] font-semibold">{t.name}</span>
                      <span className="block text-xs text-muted">
                        {t.fields.length} field{t.fields.length === 1 ? "" : "s"}
                        {t.has_header ? " · on letterhead" : ""}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Sheet>
  );
}

