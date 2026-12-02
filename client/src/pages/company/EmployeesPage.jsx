import { useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronRight, Mail, Phone, Plus, Trash2, UserPlus, Users, X } from "lucide-react";
import { api } from "@/lib/api";
import { useOpenParam } from "@/lib/useOpenParam";
import { formatDate } from "@/lib/format";
import { companyPath } from "@/lib/activeCompany";
import { EMPLOYMENT_TYPES, STATUS, labelOf, today, useLookups } from "@/lib/employees";
import { COUNTRY_OPTIONS, countryName, flagOf } from "@/lib/countries";
import { useListParams } from "@/lib/useListParams";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/FormFields";
import { Pagination, SearchInput } from "@/components/ui/ListControls";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/States";
import { Td, Th } from "@/components/ui/Table";
import { AddPersonSheet } from "./AddPersonSheet";
import { canDelete, useDeleteCandidate } from "./useDeleteCandidate";

const TABS = [
  { value: "current", label: "Current" },
  { value: "former", label: "Former" },
  { value: "all", label: "All" },
];

function SortTh({ col, sort, order, onSort, children, className }) {
  const active = sort === col;
  return (
    <Th className={className}>
      <button type="button" onClick={() => onSort(col)} className="inline-flex cursor-pointer items-center gap-1 tracking-wider uppercase hover:text-ink" aria-sort={active ? (order === "asc" ? "ascending" : "descending") : undefined}>
        {children}
        {active && <span aria-hidden>{order === "asc" ? "↑" : "↓"}</span>}
      </button>
    </Th>
  );
}

const DEPT_TONES = ["#1E4BD2", "#0F8B8D", "#C2410C", "#7C3AED", "#B4235A", "#4F7A28", "#0E7490", "#A16207"];
/** A steady colour per department, so the same team always gets the same dot. */
function toneOf(text = "") {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return DEPT_TONES[h % DEPT_TONES.length];
}

const DAY = 86_400_000;
const daysFrom = (date) => Math.round((Date.parse(today()) - Date.parse(date)) / DAY);

/** How long someone has been here: "New joiner", "4 mo", "2 yr 3 mo". Only for people still working. */
function tenure(e) {
  if (!e.joining_date || !["active", "on_notice"].includes(e.status)) return null;
  const days = daysFrom(e.joining_date);
  if (days < 0) return { text: `Starts in ${-days} day${days === -1 ? "" : "s"}`, fresh: true };
  if (days < 30) return { text: "New joiner", fresh: true };
  const months = Math.floor(days / 30.44);
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (!y) return { text: `${m} mo here` };
  return { text: m ? `${y} yr ${m} mo here` : `${y} yr${y > 1 ? "s" : ""} here` };
}

/** When a candidate is due: "In 5 days", "Today", "3 days late". */
function startsIn(date) {
  if (!date) return null;
  const d = -daysFrom(date);
  if (d === 0) return { text: "Joins today", fresh: true };
  if (d > 0) return { text: d === 1 ? "Tomorrow" : `In ${d} days`, fresh: d <= 7 };
  return { text: `${-d} day${d === -1 ? "" : "s"} past` };
}

/** One list for employees and candidates: `candidates` switches the wording and status. */
export default function EmployeesPage({ candidates = false }) {
  const { company } = useOutletContext();
  const navigate = useNavigate();
  const [params, update] = useListParams({ page: 1, q: "", status: "current", departmentId: "", nationality: "", sort: "full_name", order: "asc" });
  const [adding, setAdding] = useState(null);
  useOpenParam((v) => (v === "candidate" || v === "employee") && setAdding(v));
  const { departments } = useLookups(company.id);
  const del = useDeleteCandidate(company.id);

  const status = candidates ? "candidates" : params.status;
  const list = useQuery({
    queryKey: ["employees", company.id, { ...params, status }],
    queryFn: ({ signal }) =>
      api.get(`/companies/${company.id}/employees`, {
        query: { page: params.page, q: params.q, status, departmentId: params.departmentId, nationality: params.nationality, sort: params.sort, order: params.order, pageSize: 25 },
        signal,
      }),
    placeholderData: keepPreviousData,
  });

  const rows = list.data?.data ?? [];
  const filtered = params.q || params.departmentId || params.nationality || (!candidates && params.status !== "current");
  const open = (id) => navigate(companyPath(company.id, `employees/${id}`));

  const sortBy = (col) => update({ sort: col, order: params.sort === col && params.order === "asc" ? "desc" : "asc" });
  const sortProps = { sort: params.sort, order: params.order, onSort: sortBy };

  const total = list.data?.meta?.total;

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2.5 text-xl font-semibold">
            {candidates ? "Candidates" : "Employees"}
            {candidates && total != null && !filtered && (
              <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[0.75rem] font-semibold text-accent tabular-nums ring-1 ring-accent/10 ring-inset">{total}</span>
            )}
          </h1>
          <p className="mt-1 text-[0.8125rem] text-muted">
            {candidates ? "People you're hiring. Convert them to employees when they join." : `Everyone working at ${company.name}.`}
          </p>
        </div>
        <div className="flex gap-2">
          {candidates ? (
            <Button onClick={() => setAdding("candidate")}>
              <UserPlus className="size-4" aria-hidden />
              Add candidate
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setAdding("candidate")}>
                <UserPlus className="size-4" aria-hidden />
                Add candidate
              </Button>
              <Button onClick={() => setAdding("employee")}>
                <Plus className="size-4" aria-hidden />
                Add employee
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        <div className="flex flex-col gap-3 border-b border-line bg-linear-to-b from-paper/60 to-surface p-4 xl:flex-row xl:items-center">
          {!candidates && (
            <div role="tablist" aria-label="Who to show" className="inline-flex h-10 shrink-0 gap-0.5 self-start rounded-xl bg-paper p-1 ring-1 ring-line ring-inset">
              {TABS.map((t) => {
                const on = params.status === t.value;
                return (
                  <button
                    key={t.value}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => update({ status: t.value })}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-[0.8125rem] font-medium transition-all",
                      on ? "bg-surface font-semibold text-ink shadow-sm ring-1 ring-line" : "text-muted hover:text-ink",
                    )}
                  >
                    {t.label}
                    {on && total != null && <span className="rounded-full bg-accent-soft px-1.5 text-[0.6875rem] font-semibold text-accent tabular-nums">{total}</span>}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row">
            <SearchInput value={params.q} onChange={(q) => update({ q })} placeholder="Search name, ID, phone or passport" className="sm:flex-1 xl:max-w-sm" />
            <Select
              value={params.departmentId}
              onChange={(e) => update({ departmentId: e.target.value })}
              options={departments}
              placeholder="All departments"
              aria-label="Filter by department"
              className="sm:w-48"
            />
            <Select
              value={params.nationality}
              onChange={(e) => update({ nationality: e.target.value })}
              options={COUNTRY_OPTIONS}
              placeholder="All nationalities"
              aria-label="Filter by nationality"
              className="sm:w-48"
            />
          </div>
          {(params.q || params.departmentId || params.nationality) && (
            <button
              type="button"
              onClick={() => update({ q: "", departmentId: "", nationality: "" })}
              className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 self-start rounded-lg px-3 text-[0.8125rem] font-medium text-muted hover:bg-paper hover:text-ink xl:self-auto"
            >
              <X className="size-3.5" aria-hidden />
              Clear filters
            </button>
          )}
        </div>

        {list.isPending ? (
          <PageLoader label="Loading people" />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={list.refetch} />
        ) : rows.length === 0 ? (
          <div className="p-4">
            {filtered ? (
              <EmptyState icon={Users} title="No one matches">
                Try a different search or filter.
              </EmptyState>
            ) : candidates ? (
              <EmptyState icon={UserPlus} title="No candidates yet" action={<Button onClick={() => setAdding("candidate")}>Add candidate</Button>}>
                Add someone you're making an offer to. Their details carry over when they join.
              </EmptyState>
            ) : (
              <EmptyState icon={Users} title="No employees yet" action={<Button onClick={() => setAdding("employee")}>Add employee</Button>}>
                Add the people already working here, or start with a candidate.
              </EmptyState>
            )}
          </div>
        ) : (
          <div>
            <div className={cn("relative overflow-x-auto transition-opacity", list.isFetching && list.isPlaceholderData && "opacity-60")}>
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr>
                    <SortTh {...sortProps} col="full_name">{candidates ? "Candidate" : "Employee"}</SortTh>
                    {!candidates && <SortTh {...sortProps} col="employee_code" className="hidden md:table-cell">ID</SortTh>}
                    <Th className="hidden sm:table-cell">Role</Th>
                    <Th className="hidden xl:table-cell">Nationality</Th>
                    {candidates ? (
                      <SortTh {...sortProps} col="expected_joining_date" className="hidden md:table-cell">Expected joining</SortTh>
                    ) : (
                      <SortTh {...sortProps} col="joining_date" className="hidden md:table-cell">Joined</SortTh>
                    )}
                    <Th className="hidden 2xl:table-cell">Type</Th>
                    <Th>Status</Th>
                    <Th className={cn("w-12", !candidates && "hidden sm:table-cell")}>
                      <span className="sr-only">{candidates ? "Actions" : "Open"}</span>
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e) => {
                    const when = candidates ? startsIn(e.expected_joining_date) : tenure(e);
                    return (
                      <tr key={e.id} onClick={() => open(e.id)} className="group cursor-pointer transition-colors hover:bg-accent-soft/35">
                        <Td className="relative">
                          <span className="absolute inset-y-3 left-0 w-[3px] rounded-r-full bg-accent opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                          <div className="flex items-center gap-3">
                            <Avatar name={e.full_name} size="md" />
                            <div className="min-w-0 max-w-[40vw] sm:max-w-none">
                              <a
                                href={companyPath(company.id, `employees/${e.id}`)}
                                onClick={(ev) => {
                                  ev.preventDefault();
                                  ev.stopPropagation();
                                  open(e.id);
                                }}
                                className="block truncate text-[0.875rem] font-semibold text-ink group-hover:text-accent"
                              >
                                {e.full_name}
                              </a>
                              {/* Phones hide the other columns, so show the role there; wider screens show how to reach them. */}
                              <p className="truncate text-xs text-muted sm:hidden">{[e.designation_name, e.employee_code].filter(Boolean).join(" · ") || "No role yet"}</p>
                              <p className="hidden items-center gap-1 truncate text-xs text-muted sm:flex">
                                {e.work_email || e.personal_email ? (
                                  <>
                                    <Mail className="size-3 shrink-0 text-faint" aria-hidden />
                                    <span className="truncate">{e.work_email || e.personal_email}</span>
                                  </>
                                ) : e.phone ? (
                                  <>
                                    <Phone className="size-3 shrink-0 text-faint" aria-hidden />
                                    <span className="truncate">{e.phone}</span>
                                  </>
                                ) : (
                                  <span className="text-faint">No email or phone yet</span>
                                )}
                              </p>
                            </div>
                          </div>
                        </Td>
                        {!candidates && (
                          <Td className="hidden md:table-cell">
                            {e.employee_code ? (
                              <span className="inline-flex rounded-md bg-paper px-2 py-0.5 font-mono text-[0.75rem] font-medium text-muted ring-1 ring-line ring-inset">{e.employee_code}</span>
                            ) : (
                              <span className="text-faint">—</span>
                            )}
                          </Td>
                        )}
                        <Td className="hidden sm:table-cell">
                          {e.designation_name || e.department_name ? (
                            <div className="min-w-0">
                              <p className="truncate font-medium text-ink">{e.designation_name || <span className="font-normal text-faint">No designation</span>}</p>
                              {e.department_name && (
                                <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted">
                                  <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: toneOf(e.department_name) }} aria-hidden />
                                  {e.department_name}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-[0.8125rem] text-faint">No role yet</span>
                          )}
                        </Td>
                        <Td className="hidden text-muted xl:table-cell">
                          {e.nationality ? (
                            <span className="inline-flex items-center gap-2">
                              <span className="inline-flex size-6 items-center justify-center rounded-full bg-paper text-[0.8125rem] ring-1 ring-line" aria-hidden>
                                {flagOf(e.nationality)}
                              </span>
                              <span className="text-ink">{countryName(e.nationality)}</span>
                            </span>
                          ) : (
                            <span className="text-faint">—</span>
                          )}
                        </Td>
                        <Td className="hidden md:table-cell">
                          <p className="text-ink tabular-nums">{formatDate(candidates ? e.expected_joining_date : e.joining_date)}</p>
                          {when && <p className={cn("mt-0.5 text-xs", when.fresh ? "font-medium text-accent" : "text-muted")}>{when.text}</p>}
                        </Td>
                        <Td className="hidden text-muted 2xl:table-cell">{labelOf(EMPLOYMENT_TYPES, e.employment_type)}</Td>
                        <Td className="pr-4 pl-2 sm:px-4">
                          <Badge tone={STATUS[e.status].tone}>
                            <span className="size-1.5 rounded-full bg-current" aria-hidden />
                            {STATUS[e.status].label}
                          </Badge>
                        </Td>
                        <Td className={cn("w-12 pr-3 text-right", !candidates && "hidden sm:table-cell")}>
                          {candidates && canDelete(e) ? (
                            <button
                              type="button"
                              title={`Delete ${e.full_name}`}
                              aria-label={`Delete ${e.full_name}`}
                              disabled={del.pendingId === e.id}
                              onClick={(ev) => {
                                ev.stopPropagation();
                                del.remove(e);
                              }}
                              className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-faint transition-colors hover:bg-danger-soft hover:text-danger focus-visible:bg-danger-soft focus-visible:text-danger disabled:opacity-40"
                            >
                              <Trash2 className="size-4" aria-hidden />
                            </button>
                          ) : (
                            <ChevronRight className="ml-auto size-4 text-faint transition-all group-hover:translate-x-0.5 group-hover:text-accent" aria-hidden />
                          )}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="border-t border-line bg-paper/40 px-4 pb-4">
              <Pagination meta={list.data.meta} onPage={(page) => update({ page })} />
            </div>
          </div>
        )}
      </div>

      <AddPersonSheet open={Boolean(adding)} mode={adding} company={company} onClose={() => setAdding(null)} />
    </div>
  );
}
