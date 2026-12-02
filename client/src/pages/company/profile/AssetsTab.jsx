import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Plus, Square } from "lucide-react";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { companyPath } from "@/lib/activeCompany";
import { CONDITIONS, assetName, identifierOf } from "@/lib/assets";
import { labelOf } from "@/lib/employees";
import { Button } from "@/components/ui/Button";
import { ErrorState, PageLoader } from "@/components/ui/States";
import { AssetIcon, GiveAssetSheet, useGiveBack } from "../assets/AssetSheets";

function Row({ r, companyId, action }) {
  const ident = identifierOf(r);
  return (
    <li className="flex items-center gap-3 px-5 py-3">
      <AssetIcon type={r.type} />
      <div className="min-w-0 flex-1">
        <Link to={companyPath(companyId, `assets/${r.asset_id}`)} className="block truncate text-[0.8125rem] font-medium hover:text-accent">
          {assetName(r)}
        </Link>
        <p className="truncate text-xs text-muted">
          <span className="font-mono">{r.asset_tag}</span>
          {ident ? ` · ${ident.label} ${ident.value}` : ""}
        </p>
      </div>
      <div className="hidden shrink-0 text-right text-xs text-muted sm:block">
        {r.returned_on ? (
          <>
            <p>
              {formatDate(r.assigned_on)} – {formatDate(r.returned_on)}
            </p>
            <p>{r.status === "lost" && !r.returned_on ? "Not returned" : `Returned ${labelOf(CONDITIONS, r.condition_in).toLowerCase()}`}</p>
          </>
        ) : (
          <>
            <p>Since {formatDate(r.assigned_on)}</p>
            <p>Given {labelOf(CONDITIONS, r.condition_out).toLowerCase()}</p>
          </>
        )}
      </div>
      {action}
    </li>
  );
}

export function AssetsTab({ employee }) {
  const companyId = employee.company_id;
  const [assigning, setAssigning] = useState(false);
  const giveBack = useGiveBack(companyId);
  const held = useQuery({
    queryKey: ["employee-assets", employee.id],
    queryFn: () => api.get(`/companies/${companyId}/employees/${employee.id}/assets`),
  });
  const canReceive = ["active", "on_notice"].includes(employee.status);

  if (held.isPending) return <PageLoader label="Loading assets" />;
  if (held.isError) return <ErrorState error={held.error} onRetry={held.refetch} />;
  const { current, past } = held.data.data;

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-xl border border-line bg-surface shadow-card">
        <header className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="text-sm font-semibold">Has now{current.length ? ` (${current.length})` : ""}</h2>
          {canReceive && (
            <Button size="sm" onClick={() => setAssigning(true)}>
              <Plus className="size-4" aria-hidden />
              Give asset
            </Button>
          )}
        </header>
        {current.length === 0 ? (
          <p className="px-5 py-10 text-center text-[0.8125rem] text-muted">{canReceive ? "Nothing given to this person yet." : "Assets can be given once this person joins."}</p>
        ) : (
          <ul className="divide-y divide-line">
            {current.map((r) => (
              <Row
                key={r.assignment_id}
                r={r}
                companyId={companyId}
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={giveBack.isPending && giveBack.variables?.id === r.asset_id}
                    disabled={giveBack.isPending}
                    onClick={() => giveBack.mutate({ ...r, id: r.asset_id }, employee.full_name)}
                  >
                    <Square className="size-3.5" aria-hidden />
                    Given back
                  </Button>
                }
              />
            ))}
          </ul>
        )}
      </section>

      {past.length > 0 && (
        <section className="rounded-xl border border-line bg-surface shadow-card">
          <header className="border-b border-line px-5 py-3">
            <h2 className="text-sm font-semibold">Given before ({past.length})</h2>
          </header>
          <ul className="divide-y divide-line">
            {past.map((r) => (
              <Row key={r.assignment_id} r={r} companyId={companyId} />
            ))}
          </ul>
        </section>
      )}

      <GiveAssetSheet open={assigning} onClose={() => setAssigning(false)} companyId={companyId} employee={employee} />
    </div>
  );
}
