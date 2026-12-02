import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarOff, Check, Hash, IdCard, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { formatDays } from "@/lib/format";
import { useAuth } from "@/auth/AuthProvider";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, PageLoader } from "@/components/ui/States";

function LookupList({ companyId, kind, title, singular, placeholder }) {
  const qc = useQueryClient();
  const key = [kind, companyId];
  const base = `/companies/${companyId}/${kind}`;
  const list = useQuery({ queryKey: key, queryFn: () => api.get(base) });
  const [name, setName] = useState("");
  const [editing, setEditing] = useState(null);

  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const add = useMutation({
    mutationFn: () => api.post(base, { name }),
    onSuccess: () => (setName(""), refresh()),
    onError: (err) => toast.error(err.message),
  });
  const rename = useMutation({
    mutationFn: ({ id, name }) => api.patch(`${base}/${id}`, { name }),
    onSuccess: () => (setEditing(null), refresh()),
    onError: (err) => toast.error(err.message),
  });
  const confirm = useConfirm();
  const remove = useMutation({
    mutationFn: (id) => api.delete(`${base}/${id}`),
    onSuccess: () => (toast.success(`${singular} removed`), refresh()),
    onError: (err) => toast.error(err.message),
  });

  const rows = list.data?.data ?? [];

  return (
    <section className="rounded-xl border border-line bg-surface shadow-card">
      <header className="border-b border-line px-5 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) add.mutate();
        }}
        className="flex gap-2 border-b border-line px-5 py-3"
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={placeholder} aria-label={`New ${singular.toLowerCase()}`} maxLength={120} />
        <Button type="submit" loading={add.isPending} disabled={!name.trim()}>
          <Plus className="size-4" aria-hidden />
          Add
        </Button>
      </form>
      {list.isPending ? (
        <PageLoader />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={list.refetch} />
      ) : rows.length === 0 ? (
        <p className="px-5 py-8 text-center text-[0.8125rem] text-muted">None yet. Add the first one above.</p>
      ) : (
        <ul className="max-h-[28rem] divide-y divide-line overflow-y-auto">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-5 py-2.5">
              {editing?.id === r.id ? (
                <form
                  className="flex flex-1 items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    rename.mutate(editing);
                  }}
                >
                  <Input autoFocus value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} aria-label="Name" maxLength={120} />
                  <button type="submit" className="rounded-md p-2 text-ok hover:bg-ok-soft" aria-label="Save">
                    <Check className="size-4" />
                  </button>
                  <button type="button" onClick={() => setEditing(null)} className="rounded-md p-2 text-muted hover:bg-paper" aria-label="Cancel">
                    <X className="size-4" />
                  </button>
                </form>
              ) : (
                <>
                  <span className="flex-1 truncate text-[0.8125rem] font-medium">{r.name}</span>
                  <span className="text-xs text-muted tabular-nums">
                    {r.employee_count} {r.employee_count === 1 ? "person" : "people"}
                  </span>
                  <button type="button" onClick={() => setEditing({ id: r.id, name: r.name })} className="rounded-md p-1.5 text-muted hover:bg-paper hover:text-ink" aria-label={`Rename ${r.name}`}>
                    <Pencil className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (await confirm({ title: `Remove ${r.name}?`, body: `This ${singular.toLowerCase()} will be removed from the list.`, confirmLabel: "Remove", tone: "danger" })) remove.mutate(r.id);
                    }}
                    className="rounded-md p-1.5 text-muted hover:bg-danger-soft hover:text-danger"
                    aria-label={`Remove ${r.name}`}
                    title={r.employee_count ? "Move people out first" : "Remove"}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function CompanySetupPage() {
  const { company } = useOutletContext();
  const { isSuperAdmin } = useAuth();
  const details = useQuery({ queryKey: ["company", company.id], queryFn: () => api.get(`/companies/${company.id}`) });
  const c = details.data?.data;

  return (
    <div>
      <PageHeader title="Company setup" description={`Lists used across ${company.name}.`} />

      {c && (
        <section className="mb-5 rounded-xl border border-line bg-surface shadow-card">
          <dl className="grid divide-line sm:grid-cols-3 sm:divide-x">
            {[
              { icon: Hash, label: "Company code", value: <span className="font-mono">{c.code}</span> },
              { icon: CalendarOff, label: "Weekly off", value: formatDays(c.weekly_off_days) },
              { icon: IdCard, label: "Next employee ID", value: <span className="font-mono">{`${c.code}-${String(c.next_employee_seq).padStart(4, "0")}`}</span> },
            ].map(({ icon: Icon, label, value }) => (
              <div key={label} className="flex items-center gap-3 px-5 py-4">
                <span className="flex size-9 items-center justify-center rounded-lg bg-accent-soft text-accent">
                  <Icon className="size-4" aria-hidden />
                </span>
                <div>
                  <dt className="text-xs text-muted">{label}</dt>
                  <dd className="text-sm font-semibold">{value}</dd>
                </div>
              </div>
            ))}
          </dl>
          {!isSuperAdmin && <p className="border-t border-line px-5 py-2.5 text-xs text-muted">Only the super admin can change these.</p>}
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <LookupList companyId={company.id} kind="designations" title="Designations" singular="Designation" placeholder="e.g. Sales Executive" />
        <LookupList companyId={company.id} kind="departments" title="Departments" singular="Department" placeholder="e.g. Sales" />
      </div>
    </div>
  );
}
