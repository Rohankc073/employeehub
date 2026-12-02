import { createContext, useContext, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Building2, CalendarDays, Clock, KeyRound, Lock, Mail, MapPin, Pencil, Phone, ShieldCheck, UserPlus, Users } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatDate, formatDays } from "@/lib/format";
import { officeOf } from "@/lib/offices";
import { useAuth } from "@/auth/AuthProvider";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { CompanyAvatar } from "@/components/ui/CompanyTab";
import { Sheet } from "@/components/ui/Sheet";

const PanelContext = createContext({ open: () => {} });

/** Lets the account menus (sidebar and phone top bar) open the one "My account" panel. */
export function AccountPanelProvider({ children }) {
  const [open, setOpen] = useState(false);
  return (
    <PanelContext.Provider value={{ open: () => setOpen(true) }}>
      {children}
      <AccountPanel open={open} onClose={() => setOpen(false)} />
    </PanelContext.Provider>
  );
}

export const useAccountPanel = () => useContext(PanelContext);

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** One label/value line. Plain text, not inputs, so it reads as view-only. */
function Row({ icon: Icon, label, children }) {
  return (
    <div className="flex items-start gap-3 py-2.5">
      <span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-paper text-muted">
        <Icon className="size-3.5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <dt className="text-[0.71875rem] font-medium text-muted">{label}</dt>
        <dd className="mt-0.5 text-[0.84375rem] break-words text-ink">{children || <span className="text-faint">Not added</span>}</dd>
      </div>
    </div>
  );
}

function SectionTitle({ children, aside }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h3 className="text-[0.75rem] font-semibold tracking-[0.08em] text-muted uppercase">{children}</h3>
      {aside}
    </div>
  );
}

function ViewOnly() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-paper px-2 py-0.5 text-[0.6875rem] font-semibold text-muted ring-1 ring-line">
      <Lock className="size-3" aria-hidden />
      View only
    </span>
  );
}

const addressOf = (c) => [c.address_line1, c.address_line2, [c.city, c.state, c.postal_code].filter(Boolean).join(", "), c.country].filter(Boolean).join("\n");

function CompanyCard({ company: c, canEdit, onEdit }) {
  const office = officeOf(c);
  return (
    <article className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xs">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3.5" style={{ backgroundImage: `linear-gradient(100deg, ${c.color}1f, transparent 70%)` }}>
        <CompanyAvatar company={c} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.9375rem] font-semibold text-ink">{c.name}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.75rem] text-muted">
            <span className="rounded bg-surface/80 px-1.5 py-px font-mono text-[0.6875rem] ring-1 ring-line">{c.code}</span>
            <span>{office.short} office</span>
          </p>
        </div>
        {canEdit && (
          <Button variant="secondary" size="sm" onClick={() => onEdit(c)} aria-label={`Edit ${c.name}`}>
            <Pencil className="size-3.5" aria-hidden />
            Edit
          </Button>
        )}
      </div>
      <div className="grid grid-cols-3 divide-x divide-line border-b border-line text-center">
        <Stat label="Employees" value={c.employees} />
        <Stat label="HR people" value={c.hr_count} />
        <Stat label="Currency" value={office.currency} />
      </div>
      <dl className="divide-y divide-line px-4">
        <Row icon={MapPin} label="Address">
          {addressOf(c) && <span className="whitespace-pre-line">{addressOf(c)}</span>}
        </Row>
        <Row icon={Mail} label="Contact email">
          {c.contact_email && (
            <a href={`mailto:${c.contact_email}`} className="text-accent hover:underline">
              {c.contact_email}
            </a>
          )}
        </Row>
        <Row icon={Phone} label="Contact phone">
          {c.contact_phone}
        </Row>
        <Row icon={CalendarDays} label="Weekly off">
          {formatDays(c.weekly_off_days)}
          {office.calendar === "bs" && <span className="text-muted"> · Nepali calendar months</span>}
        </Row>
      </dl>
    </article>
  );
}

function Stat({ label, value }) {
  return (
    <div className="px-2 py-2.5">
      <p className="text-[0.9375rem] font-semibold text-ink tabular-nums">{typeof value === "number" ? value.toLocaleString() : value}</p>
      <p className="text-[0.6875rem] text-muted">{label}</p>
    </div>
  );
}

function AccountPanel({ open, onClose }) {
  const { isSuperAdmin } = useAuth();
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: ["account-profile"],
    queryFn: () => api.get("/auth/profile"),
    select: (r) => r.data,
    enabled: open,
    staleTime: 0,
  });

  const editCompany = (c) => {
    onClose();
    navigate(`/admin/companies?open=edit-${c.id}`);
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="My account"
      description={isSuperAdmin ? "Your details and the companies in EmployeeHub." : "Your details and the companies you look after."}
      width="max-w-lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Link
            to="/account"
            onClick={onClose}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-4 text-[0.84375rem] font-medium text-white shadow-sm shadow-accent/25 hover:bg-accent-hover"
          >
            <KeyRound className="size-4" aria-hidden />
            Change password
          </Link>
        </>
      }
    >
      {q.isPending ? (
        <p className="text-[0.8125rem] text-muted">Loading your details…</p>
      ) : q.isError ? (
        <div className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-[0.8125rem] text-danger">
          {q.error.message}{" "}
          <button type="button" onClick={() => q.refetch()} className="font-semibold underline">
            Try again
          </button>
        </div>
      ) : (
        <Body data={q.data} isSuperAdmin={isSuperAdmin} onEditCompany={editCompany} />
      )}
    </Sheet>
  );
}

function Body({ data, isSuperAdmin, onEditCompany }) {
  const { user, companies } = data;
  return (
    <div className="flex flex-col gap-8">
      <section aria-label="Your details">
        <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xs">
          <div className="h-16 bg-brand" aria-hidden />
          <div className="flex items-end gap-3 px-4">
            <Avatar name={user.name} size="lg" solid className="-mt-7 shadow-card ring-4 ring-surface" />
            <div className="min-w-0 flex-1 pb-1">
              <p className="truncate text-[1rem] font-semibold text-ink">{user.name}</p>
              <p className="truncate text-[0.78125rem] text-muted">{user.email}</p>
            </div>
            <span className={cn("mb-1.5 inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[0.71875rem] font-semibold", isSuperAdmin ? "bg-accent text-white" : "bg-accent-soft text-accent")}>
              <ShieldCheck className="size-3.5" aria-hidden />
              {isSuperAdmin ? "Super admin" : "HR"}
            </span>
          </div>
          <dl className="mt-2 divide-y divide-line border-t border-line px-4">
            <Row icon={Mail} label="Email (used to sign in)">
              {user.email}
            </Row>
            <Row icon={Phone} label="Phone">
              {user.phone}
            </Row>
            {user.added_by && (
              <Row icon={UserPlus} label="Added by">
                {user.added_by}
              </Row>
            )}
            <Row icon={CalendarDays} label="Account since">
              {formatDate(user.created_at)}
            </Row>
            <Row icon={Clock} label="Password last changed">
              {user.password_changed_at ? formatDate(user.password_changed_at) : "Not changed since the account was made"}
            </Row>
          </dl>
        </div>
        {!isSuperAdmin && (
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-paper px-3.5 py-3 text-[0.78125rem] leading-relaxed text-muted">
            <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Only the admin can change your details and your companies. If something here is wrong, ask them to update it. You can change your own password.
          </p>
        )}
      </section>

      <section aria-label="Companies">
        <SectionTitle aside={!isSuperAdmin && <ViewOnly />}>
          {isSuperAdmin ? "Companies" : companies.length === 1 ? "Your company" : `Your companies · ${companies.length}`}
        </SectionTitle>
        {companies.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center">
            <Building2 className="size-6 text-faint" aria-hidden />
            <p className="text-[0.8125rem] text-muted">{isSuperAdmin ? "No companies yet." : "You haven't been given a company yet. Ask the admin."}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {companies.map((c) => (
              <CompanyCard key={c.id} company={c} canEdit={isSuperAdmin} onEdit={onEditCompany} />
            ))}
          </div>
        )}
        {isSuperAdmin && (
          <p className="mt-3 flex items-start gap-2 text-[0.78125rem] text-muted">
            <Users className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            HR people see these details but can't change them.
          </p>
        )}
      </section>
    </div>
  );
}
