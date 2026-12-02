import { useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, ChevronLeft, Pencil } from "lucide-react";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { companyPath } from "@/lib/activeCompany";
import { ASSET_STATUS, CONDITIONS, assetName, typeOf } from "@/lib/assets";
import { formatMoney, labelOf } from "@/lib/employees";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ErrorState, PageLoader } from "@/components/ui/States";
import NotFoundPage from "@/pages/NotFoundPage";
import { InfoCard } from "../profile/EditSection";
import { AssetIcon, EditAssetSheet, GiveAgainSheet, ReturnSheet, useGiveBack } from "./AssetSheets";

const mono = (v) => v && <span className="font-mono">{v}</span>;

function detailItems(a) {
  const common = [
    ["Value", a.purchase_cost && formatMoney(a.purchase_cost)],
    ["Condition", labelOf(CONDITIONS, a.condition)],
  ];
  const byType = {
    laptop: [["Make", a.brand], ["Model", a.model], ["Serial number", mono(a.serial_number)], ["Configuration", a.specs]],
    phone: [["Make", a.brand], ["Model", a.model], ["IMEI", mono(a.imei)], ["IMEI 2", mono(a.imei2)], ["Serial number", mono(a.serial_number)], ["SIM number", a.sim_number]],
    sim: [["Mobile number", a.sim_number], ["Provider", a.sim_provider], ["ICCID", mono(a.sim_iccid)], ["Plan", a.specs]],
    id_card: [["Card number", mono(a.id_card_number)], ["Access", a.specs]],
    other: [["Make", a.brand], ["Item", a.model], ["Serial number", mono(a.serial_number)], ["Details", a.specs]],
  };
  return [...byType[a.type], ...common, ["Notes", a.notes && <span className="font-normal whitespace-pre-line">{a.notes}</span>, { span: 2 }]];
}

export default function AssetDetailPage() {
  const { company } = useOutletContext();
  const { assetId } = useParams();
  const [editing, setEditing] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [returning, setReturning] = useState(false);
  const giveBack = useGiveBack(company.id);

  const query = useQuery({ queryKey: ["asset", company.id, assetId], queryFn: () => api.get(`/companies/${company.id}/assets/${assetId}`) });

  if (query.isPending) return <PageLoader label="Loading asset" />;
  if (query.isError) return query.error.status === 404 ? <NotFoundPage /> : <ErrorState error={query.error} onRetry={query.refetch} />;
  const a = query.data.data;

  return (
    <div>
      <Link to={companyPath(company.id, "assets")} className="mb-4 inline-flex items-center gap-1 text-[0.8125rem] font-medium text-muted hover:text-accent">
        <ChevronLeft className="size-4" aria-hidden />
        Assets
      </Link>

      <section className="mb-5 flex flex-col gap-4 rounded-xl border border-line bg-surface p-5 shadow-card sm:flex-row sm:items-center">
        <AssetIcon type={a.type} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-xl font-semibold">{assetName(a)}</h1>
            <Badge tone={ASSET_STATUS[a.status].tone}>{ASSET_STATUS[a.status].label}</Badge>
          </div>
          <p className="mt-0.5 text-[0.8125rem] text-muted">
            {typeOf(a.type).label} · <span className="font-mono">{a.asset_tag}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setEditing(true)}>
            <Pencil className="size-4" aria-hidden />
            Edit
          </Button>
          {a.status === "assigned" ? (
            <>
              <Button variant="secondary" onClick={() => setReturning(true)}>
                Not returned / damaged…
              </Button>
              <Button loading={giveBack.isPending} onClick={() => giveBack.mutate(a)}>
                Given back
              </Button>
            </>
          ) : (
            <Button onClick={() => setAssigning(true)}>Give to someone</Button>
          )}
        </div>
      </section>

      {a.assigned_to_name && (
        <Link
          to={companyPath(company.id, `employees/${a.assigned_employee_id}?tab=assets`)}
          className="mb-5 flex items-center gap-3 rounded-lg border border-accent/20 bg-accent-soft px-5 py-3.5 hover:border-accent/40"
        >
          <Avatar name={a.assigned_to_name} />
          <div className="min-w-0 flex-1">
            <p className="text-xs text-accent">Currently with</p>
            <p className="truncate text-sm font-semibold">
              {a.assigned_to_name} {a.assigned_to_code && <span className="font-mono text-xs font-normal text-muted">{a.assigned_to_code}</span>}
            </p>
          </div>
          <p className="text-xs text-muted">since {formatDate(a.assigned_on)}</p>
        </Link>
      )}

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <InfoCard title="Details" onEdit={() => setEditing(true)} items={detailItems(a)} />

        <section className="rounded-xl border border-line bg-surface shadow-card">
          <header className="border-b border-line px-5 py-3">
            <h2 className="text-sm font-semibold">History</h2>
          </header>
          {a.history.length === 0 ? (
            <p className="px-5 py-10 text-center text-[0.8125rem] text-muted">No hand-overs recorded.</p>
          ) : (
            <ol className="px-5 py-4">
              {a.history.map((h) => (
                <li key={h.id} className="relative border-l border-line pb-5 pl-5 last:pb-0">
                  <span className="absolute top-0.5 -left-[0.4375rem] size-3.5 rounded-full border-2 border-surface bg-accent" aria-hidden />
                  <Link to={companyPath(company.id, `employees/${h.employee_id}?tab=assets`)} className="text-[0.8125rem] font-semibold hover:text-accent">
                    {h.full_name}
                  </Link>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                    <ArrowUpRight className="size-3.5 text-accent" aria-hidden />
                    Given {formatDate(h.assigned_on)} · {labelOf(CONDITIONS, h.condition_out)}
                    {h.assigned_by_name ? ` · by ${h.assigned_by_name}` : ""}
                  </p>
                  {h.assign_notes && <p className="mt-0.5 pl-5 text-xs text-muted italic">{h.assign_notes}</p>}
                  {h.returned_on ? (
                    <>
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                        <ArrowDownLeft className="size-3.5 text-ok" aria-hidden />
                        Returned {formatDate(h.returned_on)} · {labelOf(CONDITIONS, h.condition_in)}
                        {h.received_by_name ? ` · to ${h.received_by_name}` : ""}
                      </p>
                      {h.return_notes && <p className="mt-0.5 pl-5 text-xs text-muted italic">{h.return_notes}</p>}
                    </>
                  ) : (
                    <p className="mt-1 pl-5 text-xs font-medium text-accent">Still with them</p>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <EditAssetSheet open={editing} onClose={() => setEditing(false)} companyId={company.id} asset={a} />
      <GiveAgainSheet open={assigning} onClose={() => setAssigning(false)} companyId={company.id} asset={a} />
      <ReturnSheet open={returning} onClose={() => setReturning(false)} companyId={company.id} asset={a} />
    </div>
  );
}
