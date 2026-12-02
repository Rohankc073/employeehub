import { ShieldAlert } from "lucide-react";

const list = (names) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/**
 * The confirm-dialog options shown before an HR account gains or loses access to a company.
 * Giving the wrong person access exposes a whole company's records, so the dialog says
 * exactly who gets what and what they will be able to see.
 *
 * added / removed: [{ who: "Apoorva", where: "Hirevia", alsoManages: ["Talentify"] }]
 */
export function accessConfirmOptions({ added = [], removed = [] }) {
  const people = [...new Set([...added, ...removed].map((x) => x.who))];
  const places = [...new Set([...added, ...removed].map((x) => x.where))];

  let title;
  if (added.length && !removed.length) {
    title = `Give ${list([...new Set(added.map((x) => x.who))])} access to ${list([...new Set(added.map((x) => x.where))])}?`;
  } else if (removed.length && !added.length) {
    title = `Remove ${list([...new Set(removed.map((x) => x.who))])}'s access to ${list([...new Set(removed.map((x) => x.where))])}?`;
  } else {
    title = places.length === 1 ? `Change who manages ${places[0]}?` : `Change ${people[0]}'s companies?`;
  }

  const body = (
    <div className="flex flex-col gap-3">
      {added.length > 0 && (
        <div>
          <p className="font-medium text-ink">Will get access</p>
          <ul className="mt-1 flex flex-col gap-1">
            {added.map((x) => (
              <li key={`${x.who}-${x.where}`} className="rounded-md bg-accent-soft/60 px-2.5 py-1.5 text-[0.8125rem] text-ink">
                <span className="font-medium">{x.who}</span> → <span className="font-medium">{x.where}</span>
                {x.alsoManages?.length > 0 && <span className="block text-xs text-muted">Already manages {list(x.alsoManages)}</span>}
              </li>
            ))}
          </ul>
          <p className="mt-2 flex gap-2 rounded-md bg-warn-soft px-2.5 py-2 text-[0.8125rem] text-warn">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              They will see and be able to change everything in {added.length === 1 || new Set(added.map((x) => x.where)).size === 1 ? "this company" : "these companies"}:
              employees' personal details, salaries, passports and ID documents, attendance, payroll and payslips, assets and exits.
            </span>
          </p>
        </div>
      )}
      {removed.length > 0 && (
        <div>
          <p className="font-medium text-ink">Will lose access</p>
          <ul className="mt-1 flex flex-col gap-1">
            {removed.map((x) => (
              <li key={`${x.who}-${x.where}`} className="rounded-md bg-danger-soft/60 px-2.5 py-1.5 text-[0.8125rem] text-ink">
                <span className="font-medium">{x.who}</span> → <span className="font-medium">{x.where}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[0.8125rem]">They can't open that company's records any more, starting with their next click.</p>
        </div>
      )}
      <p className="text-[0.8125rem]">Only give access to people who should see this company's data.</p>
    </div>
  );

  return {
    title,
    body,
    confirmLabel: added.length ? "Yes, give access" : "Yes, remove access",
    tone: added.length ? "primary" : "danger",
  };
}
