import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Building2, Pencil, Plus, Users } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { formatDate, formatDays } from "@/lib/format";
import { useListParams } from "@/lib/useListParams";
import { useOpenParam } from "@/lib/useOpenParam";
import { useAuth } from "@/auth/AuthProvider";
import { PageHeader } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { CompanyTab } from "@/components/ui/CompanyTab";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Pagination, SearchInput, Segmented } from "@/components/ui/ListControls";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/States";
import { Table, Td, Th } from "@/components/ui/Table";
import { CompanyForm } from "./CompanyForm";
import { CompanyHrSheet } from "./CompanyHrSheet";

const DEFAULTS = { page: 1, q: "", status: "active", new: "" };

export default function CompaniesPage() {
  const [params, update] = useListParams(DEFAULTS);
  const [editing, setEditing] = useState(null);
  const [archiving, setArchiving] = useState(null);
  const [hrFor, setHrFor] = useState(null);
  // "My account" links here with ?open=edit-<id> to edit one company straight away.
  useOpenParam((v) => {
    const id = /^edit-(\d+)$/.exec(v)?.[1];
    if (id) api.get(`/companies/${id}`).then((r) => setEditing(r.data), (err) => toast.error(err.message));
  });
  const qc = useQueryClient();
  const { refreshSession } = useAuth();

  const list = useQuery({
    queryKey: ["companies", { page: params.page, q: params.q, status: params.status }],
    queryFn: ({ signal }) =>
      api.get("/companies", { query: { page: params.page, q: params.q, status: params.status, pageSize: 20, sort: "name" }, signal }),
    placeholderData: keepPreviousData,
  });

  const setStatus = useMutation({
    mutationFn: ({ id, status }) => api.post(`/companies/${id}/status`, { status }),
    onSuccess: ({ data }) => {
      toast.success(data.status === "archived" ? `${data.name} archived` : `${data.name} restored`);
      qc.invalidateQueries({ queryKey: ["companies"] });
      refreshSession();
      setArchiving(null);
    },
    onError: (err) => toast.error(err.message),
  });

  const formOpen = params.new === "1" || Boolean(editing);
  const closeForm = () => {
    setEditing(null);
    update({ new: "" });
  };

  const rows = list.data?.data ?? [];
  const filtered = params.q || params.status !== "active";

  return (
    <div>
      <PageHeader
        title="Companies"
        description="Each company has its own employees, documents and assets."
        actions={
          <Button onClick={() => update({ new: "1" })}>
            <Plus className="size-4" aria-hidden />
            Add company
          </Button>
        }
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <SearchInput value={params.q} onChange={(q) => update({ q })} placeholder="Search by name, code or city" className="sm:max-w-sm sm:flex-1" />
        <Segmented
          label="Status"
          value={params.status}
          onChange={(status) => update({ status })}
          options={[
            { value: "active", label: "Active" },
            { value: "archived", label: "Archived" },
            { value: "all", label: "All" },
          ]}
        />
      </div>

      {list.isPending ? (
        <PageLoader label="Loading companies" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={list.refetch} />
      ) : rows.length === 0 ? (
        filtered ? (
          <EmptyState icon={Building2} title="No companies match">
            Try a different search or switch the status filter.
          </EmptyState>
        ) : (
          <EmptyState icon={Building2} title="Add your first company" action={<Button onClick={() => update({ new: "1" })}>Add company</Button>}>
            After adding it you can share an existing HR or create a new one.
          </EmptyState>
        )
      ) : (
        <>
          <Table busy={list.isFetching && list.isPlaceholderData}>
            <thead>
              <tr>
                <Th>Company</Th>
                <Th className="hidden md:table-cell">City</Th>
                <Th className="hidden sm:table-cell">Weekly off</Th>
                <Th className="hidden md:table-cell">HR</Th>
                <Th className="hidden lg:table-cell">Added</Th>
                <Th className="w-0">
                  <span className="sr-only">Actions</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="hover:bg-paper/50">
                  <Td>
                    <div className="flex items-center gap-3">
                      <CompanyTab company={c} size="sm" />
                      <span className="font-medium">{c.name}</span>
                      {c.status === "archived" && <Badge>Archived</Badge>}
                    </div>
                  </Td>
                  <Td className="hidden text-muted md:table-cell">{c.city || "—"}</Td>
                  <Td className="hidden text-muted sm:table-cell">{formatDays(c.weekly_off_days)}</Td>
                  <Td className="hidden md:table-cell">
                    <button
                      type="button"
                      onClick={() => setHrFor({ company: c })}
                      className={c.hr_count ? "text-[0.8125rem] font-medium whitespace-nowrap text-accent hover:underline" : "text-[0.8125rem] font-medium whitespace-nowrap text-warn hover:underline"}
                    >
                      {c.hr_count ? `${c.hr_count} ${c.hr_count === 1 ? "HR" : "HRs"}` : "Add HR"}
                    </button>
                  </Td>
                  <Td className="hidden text-muted lg:table-cell">{formatDate(c.created_at)}</Td>
                  <Td>
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setHrFor({ company: c })} aria-label={`HR for ${c.name}`} title="Choose HR">
                        <Users className="size-4" aria-hidden />
                        <span className="hidden sm:inline">HR</span>
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>
                        <Pencil className="size-4" aria-hidden />
                        <span className="hidden sm:inline">Edit</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => (c.status === "archived" ? setStatus.mutate({ id: c.id, status: "active" }) : setArchiving(c))}
                        aria-label={c.status === "archived" ? `Restore ${c.name}` : `Archive ${c.name}`}
                      >
                        {c.status === "archived" ? <ArchiveRestore className="size-4" aria-hidden /> : <Archive className="size-4" aria-hidden />}
                      </Button>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Pagination meta={list.data.meta} onPage={(page) => update({ page })} />
        </>
      )}

      <CompanyForm open={formOpen} company={editing} onClose={closeForm} onCreated={(c) => setHrFor({ company: c, justCreated: true })} />
      <CompanyHrSheet company={hrFor?.company} justCreated={hrFor?.justCreated} onClose={() => setHrFor(null)} />

      <ConfirmDialog
        open={Boolean(archiving)}
        onClose={() => setArchiving(null)}
        onConfirm={() => setStatus.mutate({ id: archiving.id, status: "archived" })}
        loading={setStatus.isPending}
        title={`Archive ${archiving?.name}?`}
        confirmLabel="Archive company"
        tone="danger"
      >
        HR accounts lose access to this company, and it disappears from the company switcher. Nothing is deleted, and you can restore it any time from the Archived tab.
      </ConfirmDialog>
    </div>
  );
}
