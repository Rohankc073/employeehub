import { useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus, UserPlus, Users } from "lucide-react";
import { api } from "@/lib/api";
import { useOpenParam } from "@/lib/useOpenParam";
import { formatDate } from "@/lib/format";
import { companyPath } from "@/lib/activeCompany";
import { EMPLOYMENT_TYPES, STATUS, labelOf, useLookups } from "@/lib/employees";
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

/** One list for employees and candidates: `candidates` switches the wording and status. */
export default function EmployeesPage({ candidates = false }) {
  const { company } = useOutletContext();
  const navigate = useNavigate();
  const [params, update] = useListParams({ page: 1, q: "", status: "current", departmentId: "", nationality: "", sort: "full_name", order: "asc" });
  const [adding, setAdding] = useState(null);
  useOpenParam((v) => (v === "candidate" || v === "employee") && setAdding(v));
  const { departments } = useLookups(company.id);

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

  return (
    <div>
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold">{candidates ? "Candidates" : "Employees"}</h1>
          <p className="mt-0.5 text-[13px] text-muted">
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

      <div className="rounded-xl border border-line bg-surface shadow-card">
        {!candidates && (
          <div className="flex gap-6 border-b border-line px-4" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.value}
                role="tab"
                aria-selected={params.status === t.value}
                onClick={() => update({ status: t.value })}
                className={cn(
                  "-mb-px border-b-2 py-3 text-[13px] font-medium transition-colors",
                  params.status === t.value ? "border-accent text-accent" : "border-transparent text-muted hover:text-ink"
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-3 p-4 sm:flex-row">
          <SearchInput value={params.q} onChange={(q) => update({ q })} placeholder="Search name, ID, phone or passport" className="sm:max-w-sm sm:flex-1" />
          <Select
            value={params.departmentId}
            onChange={(e) => update({ departmentId: e.target.value })}
            options={departments}
            placeholder="All departments"
            aria-label="Filter by department"
            className="sm:w-52"
          />
          <Select
            value={params.nationality}
            onChange={(e) => update({ nationality: e.target.value })}
            options={COUNTRY_OPTIONS}
            placeholder="All nationalities"
            aria-label="Filter by nationality"
            className="sm:w-52"
          />
        </div>

        {list.isPending ? (
          <PageLoader label="Loading people" />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={list.refetch} />
        ) : rows.length === 0 ? (
          <div className="p-4 pt-0">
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
          <div className="border-t border-line">
            <div className={cn("overflow-x-auto transition-opacity", list.isFetching && list.isPlaceholderData && "opacity-60")}>
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr>
                    <SortTh {...sortProps} col="full_name">{candidates ? "Candidate" : "Employee"}</SortTh>
                    {!candidates && <SortTh {...sortProps} col="employee_code" className="hidden md:table-cell">Employee ID</SortTh>}
                    <Th className="hidden sm:table-cell">Designation</Th>
                    <Th className="hidden lg:table-cell">Department</Th>
                    <Th className="hidden xl:table-cell">Nationality</Th>
                    {candidates ? (
                      <SortTh {...sortProps} col="expected_joining_date" className="hidden md:table-cell">Expected joining</SortTh>
                    ) : (
                      <SortTh {...sortProps} col="joining_date" className="hidden md:table-cell">Joined</SortTh>
                    )}
                    <Th className="hidden 2xl:table-cell">Type</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e) => (
                    <tr key={e.id} onClick={() => open(e.id)} className="cursor-pointer hover:bg-accent-soft/40">
                      <Td>
                        <div className="flex items-center gap-3">
                          <Avatar name={e.full_name} />
                          <div className="min-w-0">
                            <a
                              href={companyPath(company.id, `employees/${e.id}`)}
                              onClick={(ev) => {
                                ev.preventDefault();
                                ev.stopPropagation();
                                open(e.id);
                              }}
                              className="block truncate font-medium text-ink hover:text-accent"
                            >
                              {e.full_name}
                            </a>
                            <p className="truncate text-xs text-muted">{e.work_email || e.personal_email || e.phone || "No contact yet"}</p>
                          </div>
                        </div>
                      </Td>
                      {!candidates && <Td className="hidden font-mono text-[13px] text-muted md:table-cell">{e.employee_code || "—"}</Td>}
                      <Td className="hidden sm:table-cell">{e.designation_name || <span className="text-faint">—</span>}</Td>
                      <Td className="hidden text-muted lg:table-cell">{e.department_name || "—"}</Td>
                      <Td className="hidden text-muted xl:table-cell">{e.nationality ? `${flagOf(e.nationality)} ${countryName(e.nationality)}` : "—"}</Td>
                      <Td className="hidden text-muted md:table-cell">{formatDate(candidates ? e.expected_joining_date : e.joining_date)}</Td>
                      <Td className="hidden text-muted 2xl:table-cell">{labelOf(EMPLOYMENT_TYPES, e.employment_type)}</Td>
                      <Td>
                        <Badge tone={STATUS[e.status].tone}>{STATUS[e.status].label}</Badge>
                      </Td>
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
      </div>

      <AddPersonSheet open={Boolean(adding)} mode={adding} company={company} onClose={() => setAdding(null)} />
    </div>
  );
}
