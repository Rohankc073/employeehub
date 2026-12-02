import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Pencil, Plus, UserCog, UserRoundCheck, UserRoundX } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useListParams } from "@/lib/useListParams";
import { useAuth } from "@/auth/AuthProvider";
import { PageHeader } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { CompanyTab } from "@/components/ui/CompanyTab";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Pagination, SearchInput, Segmented } from "@/components/ui/ListControls";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/States";
import { Table, Td, Th } from "@/components/ui/Table";
import { HrAccountForm, ResetPasswordForm } from "./HrAccountForms";

const DEFAULTS = { page: 1, q: "", status: "all", companyId: "" };

export default function HrAccountsPage() {
  const [params, update] = useListParams(DEFAULTS);
  const { companies } = useAuth();
  const qc = useQueryClient();
  const [form, setForm] = useState({ open: false, account: null });
  const [resetting, setResetting] = useState(null);
  const [disabling, setDisabling] = useState(null);

  const list = useQuery({
    queryKey: ["hr-accounts", params],
    queryFn: ({ signal }) => api.get("/hr-accounts", { query: { ...params, pageSize: 20, sort: "name" }, signal }),
    placeholderData: keepPreviousData,
  });

  const setStatus = useMutation({
    mutationFn: ({ id, status }) => api.post(`/hr-accounts/${id}/status`, { status }),
    onSuccess: ({ data }) => {
      toast.success(data.status === "disabled" ? `${data.name} can no longer sign in` : `${data.name} can sign in again`);
      qc.invalidateQueries({ queryKey: ["hr-accounts"] });
      setDisabling(null);
    },
    onError: (err) => toast.error(err.message),
  });

  const rows = list.data?.data ?? [];
  const filtered = params.q || params.status !== "all" || params.companyId;

  return (
    <div>
      <PageHeader
        title="HR accounts"
        description="People who manage employees, documents and assets for the companies you link them to."
        actions={
          <Button onClick={() => setForm({ open: true, account: null })}>
            <Plus className="size-4" aria-hidden />
            Add HR account
          </Button>
        }
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <SearchInput value={params.q} onChange={(q) => update({ q })} placeholder="Search by name, email or phone" className="sm:max-w-sm sm:flex-1" />
        <select
          value={params.companyId}
          onChange={(e) => update({ companyId: e.target.value })}
          aria-label="Filter by company"
          className="h-10 rounded-lg border border-line-strong bg-surface px-3 text-sm outline-none focus:border-accent"
        >
          <option value="">All companies</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <Segmented
          label="Status"
          value={params.status}
          onChange={(status) => update({ status })}
          options={[
            { value: "all", label: "All" },
            { value: "active", label: "Active" },
            { value: "disabled", label: "Turned off" },
          ]}
        />
      </div>

      {list.isPending ? (
        <PageLoader label="Loading HR accounts" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={list.refetch} />
      ) : rows.length === 0 ? (
        filtered ? (
          <EmptyState icon={UserCog} title="No HR accounts match">
            Try a different search or filter.
          </EmptyState>
        ) : (
          <EmptyState icon={UserCog} title="Add your first HR account" action={<Button onClick={() => setForm({ open: true, account: null })}>Add HR account</Button>}>
            HR accounts sign in and manage the companies you link them to.
          </EmptyState>
        )
      ) : (
        <>
          <Table busy={list.isFetching && list.isPlaceholderData}>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th className="hidden md:table-cell">Companies</Th>
                <Th className="hidden lg:table-cell">Last sign-in</Th>
                <Th className="hidden sm:table-cell">Status</Th>
                <Th className="w-0">
                  <span className="sr-only">Actions</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="hover:bg-paper/50">
                  <Td>
                    <p className="font-medium">{a.name}</p>
                    <p className="text-[0.8125rem] text-muted">{a.email}</p>
                  </Td>
                  <Td className="hidden md:table-cell">
                    {a.companies.length ? (
                      <div className="flex flex-wrap gap-1">
                        {a.companies.map((c) => (
                          <CompanyTab key={c.id} company={c} size="sm" />
                        ))}
                      </div>
                    ) : (
                      <span className="text-sm text-warn">None linked</span>
                    )}
                  </Td>
                  <Td className="hidden text-muted lg:table-cell">{formatDateTime(a.last_login_at)}</Td>
                  <Td className="hidden sm:table-cell">{a.status === "active" ? <Badge tone="ok">Active</Badge> : <Badge>Turned off</Badge>}</Td>
                  <Td>
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setForm({ open: true, account: a })} aria-label={`Edit ${a.name}`}>
                        <Pencil className="size-4" aria-hidden />
                        <span className="hidden sm:inline">Edit</span>
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setResetting(a)} aria-label={`Reset password for ${a.name}`} title="Reset password">
                        <KeyRound className="size-4" aria-hidden />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => (a.status === "active" ? setDisabling(a) : setStatus.mutate({ id: a.id, status: "active" }))}
                        aria-label={a.status === "active" ? `Turn off ${a.name}` : `Turn on ${a.name}`}
                        title={a.status === "active" ? "Turn off sign-in" : "Turn on sign-in"}
                      >
                        {a.status === "active" ? <UserRoundX className="size-4" aria-hidden /> : <UserRoundCheck className="size-4" aria-hidden />}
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

      <HrAccountForm key={form.account?.id ?? "new"} open={form.open} account={form.account} onClose={() => setForm({ open: false, account: null })} />
      <ResetPasswordForm account={resetting} onClose={() => setResetting(null)} />

      <ConfirmDialog
        open={Boolean(disabling)}
        onClose={() => setDisabling(null)}
        onConfirm={() => setStatus.mutate({ id: disabling.id, status: "disabled" })}
        loading={setStatus.isPending}
        title={`Turn off ${disabling?.name}'s account?`}
        confirmLabel="Turn off account"
        tone="danger"
      >
        They're signed out right away and can't sign in until you turn the account back on. Their past changes stay in the records.
      </ConfirmDialog>
    </div>
  );
}
