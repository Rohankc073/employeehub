import { useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Package, Plus, Square } from "lucide-react";
import { api } from "@/lib/api";
import { useOpenParam } from "@/lib/useOpenParam";
import { formatDate } from "@/lib/format";
import { companyPath } from "@/lib/activeCompany";
import { ASSET_STATUS, ASSET_TYPES, assetName, identifierOf } from "@/lib/assets";
import { useListParams } from "@/lib/useListParams";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/FormFields";
import { Pagination, SearchInput } from "@/components/ui/ListControls";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/States";
import { Th, Td } from "@/components/ui/Table";
import { AssetIcon, GiveAssetSheet, useGiveBack } from "./AssetSheets";

const TABS = [
  { value: "assigned", label: "With employees" },
  { value: "returned", label: "Returned" },
  { value: "lost", label: "Not returned" },
  { value: "all", label: "All" },
];

function TypeCard({ type, count, active, onClick }) {
  const Icon = type.icon;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex items-center gap-3 rounded-lg border bg-surface p-3.5 text-left shadow-card transition-all",
        active ? "border-accent ring-2 ring-accent/15" : "border-line hover:border-line-strong"
      )}
    >
      <span
        className="flex size-11 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset"
        style={{ backgroundImage: `linear-gradient(135deg, ${type.color}10, ${type.color}24)`, color: type.color, "--tw-ring-color": `${type.color}30` }}
      >
        <Icon className="size-6" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-xl leading-none font-semibold tabular-nums">{count ?? "—"}</span>
        <span className="mt-1 block text-xs text-muted">{type.plural} given</span>
      </span>
    </button>
  );
}

export default function AssetsPage() {
  const { company } = useOutletContext();
  const navigate = useNavigate();
  const [params, update] = useListParams({ page: 1, q: "", type: "", status: "assigned" });
  const [giving, setGiving] = useState(false);
  useOpenParam((v) => v === "give" && setGiving(true));
  const giveBack = useGiveBack(company.id);

  const summary = useQuery({ queryKey: ["asset-summary", company.id], queryFn: () => api.get(`/companies/${company.id}/assets/summary`) });
  const list = useQuery({
    queryKey: ["assets", company.id, params],
    queryFn: ({ signal }) =>
      api.get(`/companies/${company.id}/assets`, { query: { page: params.page, q: params.q, type: params.type, status: params.status, pageSize: 25, sort: "assigned_on", order: "desc" }, signal }),
    placeholderData: keepPreviousData,
  });

  const rows = list.data?.data ?? [];
  const filtered = params.q || params.type || params.status !== "assigned";
  const open = (id) => navigate(companyPath(company.id, `assets/${id}`));

  return (
    <div>
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold">Assets</h1>
          <p className="mt-0.5 text-[0.8125rem] text-muted">Laptops, phones, SIMs and ID cards given to employees.</p>
        </div>
        <Button onClick={() => setGiving(true)}>
          <Plus className="size-4" aria-hidden />
          Give asset
        </Button>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {ASSET_TYPES.map((t) => (
          <TypeCard key={t.value} type={t} count={summary.data?.data?.[t.value]?.assigned} active={params.type === t.value} onClick={() => update({ type: params.type === t.value ? "" : t.value })} />
        ))}
      </div>

      <div className="rounded-xl border border-line bg-surface shadow-card">
        <div className="flex gap-6 overflow-x-auto overflow-y-hidden border-b border-line px-4" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.value}
              role="tab"
              aria-selected={params.status === t.value}
              onClick={() => update({ status: t.value })}
              className={cn(
                "-mb-px border-b-2 py-3 text-[0.8125rem] font-medium whitespace-nowrap transition-colors",
                params.status === t.value ? "border-accent text-accent" : "border-transparent text-muted hover:text-ink"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-3 p-4 sm:flex-row">
          <SearchInput value={params.q} onChange={(q) => update({ q })} placeholder="Search person, model, IMEI, serial or number" className="sm:max-w-sm sm:flex-1" />
          <Select value={params.type} onChange={(e) => update({ type: e.target.value })} options={ASSET_TYPES.map((t) => ({ value: t.value, label: t.plural }))} placeholder="All types" aria-label="Filter by type" className="sm:w-44" />
        </div>

        {list.isPending ? (
          <PageLoader label="Loading assets" />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={list.refetch} />
        ) : rows.length === 0 ? (
          <div className="p-4 pt-0">
            {filtered ? (
              <EmptyState icon={Package} title="Nothing matches">
                Try a different search, type or tab.
              </EmptyState>
            ) : (
              <EmptyState icon={Package} title="No assets given yet" action={<Button onClick={() => setGiving(true)}>Give asset</Button>}>
                When you hand someone a laptop, phone, SIM or ID card, record it here.
              </EmptyState>
            )}
          </div>
        ) : (
          <div className="border-t border-line">
            <div className={cn("relative overflow-x-auto transition-opacity", list.isFetching && list.isPlaceholderData && "opacity-60")}>
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr>
                    <Th>Employee</Th>
                    <Th>Asset</Th>
                    <Th className="hidden xl:table-cell">Identifier</Th>
                    <Th className="hidden md:table-cell">Given on</Th>
                    <Th className="w-0">
                      <span className="sr-only">Actions</span>
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a) => {
                    const ident = identifierOf(a);
                    const person = a.assigned_to_name ?? a.last_holder_name;
                    return (
                      <tr key={a.id} onClick={() => open(a.id)} className="cursor-pointer hover:bg-accent-soft/40">
                        <Td>
                          {person ? (
                            <div className="flex items-center gap-2.5">
                              <Avatar name={person} size="sm" />
                              <div className="min-w-0">
                                {a.assigned_to_name ? (
                                  <Link
                                    to={companyPath(company.id, `employees/${a.assigned_employee_id}?tab=assets`)}
                                    onClick={(e) => e.stopPropagation()}
                                    className="block truncate text-[0.8125rem] font-medium hover:text-accent"
                                  >
                                    {person}
                                  </Link>
                                ) : (
                                  <p className="truncate text-[0.8125rem] font-medium text-muted">{person}</p>
                                )}
                                {a.status !== "assigned" && <Badge tone={ASSET_STATUS[a.status].tone}>{ASSET_STATUS[a.status].label}</Badge>}
                              </div>
                            </div>
                          ) : (
                            <span className="text-faint">—</span>
                          )}
                        </Td>
                        <Td>
                          <div className="flex items-center gap-3">
                            <AssetIcon type={a.type} />
                            <div className="min-w-0">
                              <p className="truncate font-medium">{assetName(a)}</p>
                              <p className="font-mono text-xs text-muted">{a.asset_tag}</p>
                            </div>
                          </div>
                        </Td>
                        <Td className="hidden xl:table-cell">
                          {ident ? (
                            <>
                              <p className="text-xs text-muted">{ident.label}</p>
                              <p className="font-mono text-[0.8125rem]">{ident.value}</p>
                            </>
                          ) : (
                            <span className="text-faint">—</span>
                          )}
                        </Td>
                        <Td className="hidden text-muted md:table-cell">
                          {a.status === "assigned" ? formatDate(a.assigned_on) : a.last_returned_on ? `Back ${formatDate(a.last_returned_on)}` : "—"}
                        </Td>
                        <Td>
                          <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                            {a.status === "assigned" && (
                              <Button variant="secondary" size="sm" loading={giveBack.isPending && giveBack.variables?.id === a.id} disabled={giveBack.isPending} onClick={() => giveBack.mutate(a)}>
                                <Square className="size-3.5" aria-hidden />
                                Given back
                              </Button>
                            )}
                          </div>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-4 pb-4">
              <Pagination meta={list.data.meta} onPage={(page) => update({ page })} />
            </div>
          </div>
        )}
      </div>

      <GiveAssetSheet open={giving} onClose={() => setGiving(false)} companyId={company.id} />
    </div>
  );
}
