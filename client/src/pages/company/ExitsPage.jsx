import { useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { EmployeePicker } from "./EmployeePicker";
import { ExitDetailsSheet } from "./profile/ExitTab";
import { api } from "@/lib/api";
import { useOpenParam } from "@/lib/useOpenParam";
import { formatDate } from "@/lib/format";
import { companyPath } from "@/lib/activeCompany";
import { EXIT_STATUS, EXIT_TYPES, daysUntil } from "@/lib/exits";
import { labelOf } from "@/lib/employees";
import { useListParams } from "@/lib/useListParams";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Pagination, SearchInput } from "@/components/ui/ListControls";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/States";
import { Td, Th } from "@/components/ui/Table";

const TABS = [
  { value: "in_progress", label: "Leaving" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All" },
];

function Progress({ done, total }) {
  const pct = total ? Math.round((done / total) * 100) : 100;
  return (
    <div className="flex items-center gap-2.5">
      <div className="h-1.5 w-24 rounded-full bg-paper">
        <div
          className={cn(
            "h-1.5 rounded-full",
            pct === 100 ? "bg-ok" : "bg-accent",
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs text-muted tabular-nums">
        {done}/{total}
      </span>
    </div>
  );
}

export default function ExitsPage() {
  const { company } = useOutletContext();
  const navigate = useNavigate();
  const [params, update] = useListParams({
    page: 1,
    q: "",
    status: "in_progress",
  });
  const [picking, setPicking] = useState(false);
  useOpenParam((v) => v === "start" && setPicking(true));
  const [leaver, setLeaver] = useState(null);

  const list = useQuery({
    queryKey: ["exits", company.id, params],
    queryFn: ({ signal }) =>
      api.get(`/companies/${company.id}/exits`, {
        query: {
          ...params,
          pageSize: 25,
          sort:
            params.status === "in_progress" ? "last_working_day" : "created_at",
          order: params.status === "in_progress" ? "asc" : "desc",
        },
        signal,
      }),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Exits</h1>
          <p className="mt-0.5 text-[0.8125rem] text-muted">
            People leaving {company.name}.
          </p>
        </div>
        <Button variant="secondary" onClick={() => setPicking(true)}>
          <LogOut className="size-4" aria-hidden />
          Start exit
        </Button>
      </div>

      <div className="rounded-xl border border-line bg-surface shadow-card">
        <div
          className="flex gap-6 overflow-x-auto overflow-y-hidden border-b border-line px-4"
          role="tablist"
        >
          {TABS.map((t) => (
            <button
              key={t.value}
              role="tab"
              aria-selected={params.status === t.value}
              onClick={() => update({ status: t.value })}
              className={cn(
                "-mb-px border-b-2 py-3 text-[0.8125rem] font-medium whitespace-nowrap transition-colors",
                params.status === t.value
                  ? "border-accent text-accent"
                  : "border-transparent text-muted hover:text-ink",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="p-4">
          <SearchInput
            value={params.q}
            onChange={(q) => update({ q })}
            placeholder="Search name or employee ID"
            className="sm:max-w-sm"
          />
        </div>

        {list.isPending ? (
          <PageLoader label="Loading exits" />
        ) : list.isError ? (
          <ErrorState error={list.error} onRetry={list.refetch} />
        ) : rows.length === 0 ? (
          <div className="p-4 pt-0">
            <EmptyState
              icon={LogOut}
              title={
                params.status === "in_progress"
                  ? "No one is leaving right now"
                  : "Nothing here"
              }
            >
              {params.status === "in_progress"
                ? "Use Start exit above, or the button on an employee’s profile."
                : "Try another tab or search."}
            </EmptyState>
          </div>
        ) : (
          <div className="border-t border-line">
            <div
              className={cn(
                "relative overflow-x-auto",
                list.isFetching && list.isPlaceholderData && "opacity-60",
              )}
            >
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr>
                    <Th>Employee</Th>
                    <Th className="hidden md:table-cell">Reason</Th>
                    <Th>Last working day</Th>
                    <Th className="hidden sm:table-cell">Checklist</Th>
                    <Th className="hidden lg:table-cell">Assets held</Th>
                    <Th className="hidden lg:table-cell">Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => {
                    const left = daysUntil(x.last_working_day);
                    return (
                      <tr
                        key={x.id}
                        onClick={() =>
                          navigate(
                            companyPath(
                              company.id,
                              `employees/${x.employee_id}?tab=exit`,
                            ),
                          )
                        }
                        className="cursor-pointer hover:bg-accent-soft/40"
                      >
                        <Td>
                          <div className="flex items-center gap-3">
                            <Avatar name={x.full_name} />
                            <div className="min-w-0">
                              <p className="truncate font-medium">
                                {x.full_name}
                              </p>
                              <p className="truncate text-xs text-muted">
                                {[x.designation_name, x.employee_code]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            </div>
                          </div>
                        </Td>
                        <Td className="hidden text-muted md:table-cell">
                          {labelOf(EXIT_TYPES, x.exit_type)}
                        </Td>
                        <Td>
                          <p className="text-[0.8125rem]">
                            {formatDate(x.last_working_day)}
                          </p>
                          {x.status === "in_progress" && (
                            <p
                              className={cn(
                                "text-xs",
                                left < 0
                                  ? "text-danger"
                                  : left <= 7
                                    ? "text-warn"
                                    : "text-muted",
                              )}
                            >
                              {left > 0
                                ? `in ${left} days`
                                : left === 0
                                  ? "today"
                                  : `${-left} days ago`}
                            </p>
                          )}
                        </Td>
                        <Td className="hidden sm:table-cell">
                          <Progress
                            done={Number(x.items_done)}
                            total={Number(x.items_total)}
                          />
                        </Td>
                        <Td className="hidden lg:table-cell">
                          {Number(x.assets_held) > 0 ? (
                            <Badge tone="warn">
                              {x.assets_held} to collect
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted">None</span>
                          )}
                        </Td>
                        <Td className="hidden lg:table-cell">
                          <Badge tone={EXIT_STATUS[x.status].tone}>
                            {EXIT_STATUS[x.status].label}
                          </Badge>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-4 pb-4">
              <Pagination
                meta={list.data.meta}
                onPage={(page) => update({ page })}
              />
            </div>
          </div>
        )}
      </div>
      <PickLeaverSheet
        open={picking}
        onClose={() => setPicking(false)}
        companyId={company.id}
        onPick={(p) => {
          setPicking(false);
          setLeaver({
            id: p.id,
            full_name: p.full_name,
            company_id: company.id,
          });
        }}
      />
      {leaver && (
        <ExitDetailsSheet
          open
          onClose={() => setLeaver(null)}
          employee={leaver}
          onStarted={() =>
            navigate(companyPath(company.id, `employees/${leaver.id}?tab=exit`))
          }
        />
      )}
    </div>
  );
}

function PickLeaverSheet({ open, onClose, companyId, onPick }) {
  const [picked, setPicked] = useState(null);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      width="max-w-md"
      title="Who is leaving?"
      description="Pick a current employee. Next you'll set their last working day."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!picked}
            onClick={() => (onPick(picked), setPicked(null))}
          >
            Continue
          </Button>
        </>
      }
    >
      <Field label="Employee">
        {() => (
          <EmployeePicker
            companyId={companyId}
            value={picked?.id ?? null}
            valueLabel={picked?.full_name}
            onChange={(id, name) =>
              setPicked(id ? { id, full_name: name } : null)
            }
          />
        )}
      </Field>
    </Sheet>
  );
}
