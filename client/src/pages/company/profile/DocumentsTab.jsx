import { useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, Download, Eye, FileText, Image as ImageIcon, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { docCategoriesFor, formatBytes, labelOf, requiredDocuments } from "@/lib/employees";
import { countryName } from "@/lib/countries";
import { cn } from "@/lib/cn";
import { officeOf } from "@/lib/offices";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Select } from "@/components/ui/FormFields";
import { ErrorState, PageLoader } from "@/components/ui/States";

const ACCEPT = ".pdf,.docx,.jpg,.jpeg,.png,.webp";
const MAX_MB = 10;

export function DocumentsTab({ employee }) {
  const { company } = useOutletContext() ?? {};
  const office = officeOf(company);
  const local = employee.nationality === office.code;
  const base = `/companies/${employee.company_id}/employees/${employee.id}/documents`;
  const qc = useQueryClient();
  const inputRef = useRef(null);
  const categories = docCategoriesFor(employee.nationality);
  const [category, setCategory] = useState("passport");
  const [dragging, setDragging] = useState(false);
  const [removing, setRemoving] = useState(null);

  const docs = useQuery({ queryKey: ["documents", employee.id], queryFn: () => api.get(base) });

  const upload = useMutation({
    mutationFn: (file) => {
      const form = new FormData();
      form.append("category", category);
      form.append("file", file);
      return api.post(base, form);
    },
    onSuccess: ({ data }) => {
      toast.success(`${data.title} uploaded`);
      qc.invalidateQueries({ queryKey: ["documents", employee.id] });
      qc.invalidateQueries({ queryKey: ["employee", employee.company_id, String(employee.id)] });
    },
    onError: (err) => toast.error(err.message),
  });

  const remove = useMutation({
    mutationFn: (doc) => api.delete(`${base}/${doc.id}`),
    onSuccess: () => {
      toast.success("Document removed");
      qc.invalidateQueries({ queryKey: ["documents", employee.id] });
      setRemoving(null);
    },
    onError: (err) => toast.error(err.message),
  });

  const send = (files) => {
    for (const file of files) {
      if (file.size > MAX_MB * 1024 * 1024) {
        toast.error(`${file.name} is over ${MAX_MB} MB.`);
        continue;
      }
      upload.mutate(file);
    }
  };

  const rows = docs.data?.data ?? [];
  const have = new Set(rows.map((d) => d.category));
  const required = requiredDocuments(employee.nationality, office.code);
  const missing = required.filter((c) => !have.has(c)).length;

  const uploadFor = (cat) => {
    setCategory(cat);
    // Let the select update before opening the file chooser.
    setTimeout(() => inputRef.current?.click(), 0);
  };

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-xl border border-line bg-surface shadow-card">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <h2 className="text-sm font-semibold">
            Required documents
            {employee.nationality && (
              <span className="font-normal text-muted"> · {local ? `Local employee in ${office.short}` : `${countryName(employee.nationality)} national working in ${office.short}`}</span>
            )}
          </h2>
          {!docs.isPending && (
            <span className={missing ? "text-xs font-medium text-warn" : "text-xs font-medium text-ok"}>
              {missing ? `${missing} missing` : "All on file"}
            </span>
          )}
        </header>
        {!employee.nationality && <p className="border-b border-line bg-warn-soft px-5 py-2.5 text-xs text-warn">Add this person's nationality (About → Personal details) to see the right ID documents.</p>}
        <ul className="-mb-px grid overflow-hidden rounded-b-lg sm:grid-cols-2 lg:grid-cols-3">
          {required.map((cat) => {
            const done = have.has(cat);
            return (
              <li key={cat} className="flex items-center gap-2.5 border-b border-line px-5 py-3 sm:border-r sm:[&:nth-child(2n)]:border-r-0 lg:[&:nth-child(2n)]:border-r lg:[&:nth-child(3n)]:border-r-0">
                {done ? <CheckCircle2 className="size-4 shrink-0 text-ok" aria-hidden /> : <Circle className="size-4 shrink-0 text-faint" aria-hidden />}
                <span className={cn("flex-1 text-[0.8125rem]", done ? "text-ink" : "text-muted")}>{labelOf(categories, cat)}</span>
                {!done && (
                  <button type="button" onClick={() => uploadFor(cat)} className="text-xs font-medium text-accent hover:underline">
                    Upload
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="rounded-xl border border-line bg-surface p-5 shadow-card">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <div className="sm:w-60">
            <label htmlFor="doc-category" className="mb-1.5 block text-[0.8125rem] font-medium text-muted">
              Document type
            </label>
            <Select id="doc-category" value={category} onChange={(e) => setCategory(e.target.value)} options={categories} placeholder="Select type" />
          </div>
          <p className="text-xs text-muted sm:pb-2.5">PDF, Word, JPG, PNG or WebP · up to {MAX_MB} MB</p>
        </div>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            send(e.dataTransfer.files);
          }}
          className={cn(
            "mt-4 flex w-full flex-col items-center gap-2 rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors",
            dragging ? "border-accent bg-accent-soft" : "border-line-strong hover:border-accent hover:bg-accent-soft/40"
          )}
        >
          <UploadCloud className="size-7 text-accent" aria-hidden />
          <span className="text-sm font-medium">{upload.isPending ? "Uploading…" : "Drop files here or click to choose"}</span>
          <span className="text-xs text-muted">Saved as {labelOf(categories, category)}</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            send(e.target.files);
            e.target.value = "";
          }}
        />
      </section>

      <section className="rounded-xl border border-line bg-surface shadow-card">
        <header className="border-b border-line px-5 py-3">
          <h2 className="text-sm font-semibold">Documents{rows.length ? ` (${rows.length})` : ""}</h2>
        </header>
        {docs.isPending ? (
          <PageLoader label="Loading documents" />
        ) : docs.isError ? (
          <ErrorState error={docs.error} onRetry={docs.refetch} />
        ) : rows.length === 0 ? (
          <p className="px-5 py-10 text-center text-[0.8125rem] text-muted">No documents yet. Start with the ones in the list above.</p>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((d) => {
              const viewable = d.mime_type === "application/pdf" || d.mime_type.startsWith("image/");
              const href = `/api${base}/${d.id}/download`;
              return (
                <li key={d.id} className="flex items-center gap-3 px-5 py-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
                    {d.mime_type.startsWith("image/") ? <ImageIcon className="size-4" /> : <FileText className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.8125rem] font-medium">{d.title}</p>
                    <p className="truncate text-xs text-muted">
                      {labelOf(categories, d.category)} · {formatBytes(d.size_bytes)} · {formatDate(d.created_at)}
                      {d.uploaded_by_name ? ` · ${d.uploaded_by_name}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {viewable && (
                      <a href={`${href}?inline=1`} target="_blank" rel="noopener noreferrer" className="rounded-md p-2 text-muted hover:bg-paper hover:text-ink" aria-label={`View ${d.title}`} title="View">
                        <Eye className="size-4" />
                      </a>
                    )}
                    <a href={href} className="rounded-md p-2 text-muted hover:bg-paper hover:text-ink" aria-label={`Download ${d.title}`} title="Download">
                      <Download className="size-4" />
                    </a>
                    <button type="button" onClick={() => setRemoving(d)} className="rounded-md p-2 text-muted hover:bg-danger-soft hover:text-danger" aria-label={`Remove ${d.title}`} title="Remove">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={() => remove.mutate(removing)}
        loading={remove.isPending}
        title={`Remove ${removing?.title}?`}
        confirmLabel="Remove document"
        tone="danger"
      >
        It disappears from this profile. The removal is recorded in the audit log.
      </ConfirmDialog>
    </div>
  );
}
