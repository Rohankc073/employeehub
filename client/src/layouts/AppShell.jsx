import { useEffect, useRef, useState } from "react";
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { NotificationsBell, useNotifications } from "./NotificationsBell";
import {
  Building2,
  CalendarCheck,
  Check,
  ChevronsUpDown,
  DoorOpen,
  FileSignature,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings2,
  UserCog,
  UserPlus,
  UserRound,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { companyPath, useActiveCompany } from "@/lib/activeCompany";
import { officeOf } from "@/lib/offices";
import { Avatar } from "@/components/ui/Avatar";
import { CompanyAvatar } from "@/components/ui/CompanyTab";
import { Logo, LogoMark } from "@/components/ui/Logo";
import { FEATURES } from "@/lib/features";
import { AccountPanelProvider, useAccountPanel } from "./AccountPanel";

function useOutsideClose(open, setOpen) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open, setOpen]);
  return ref;
}

const BADGE = {
  info: { pill: "bg-nav-active/15 text-nav-active ring-nav-active/25", dot: "bg-nav-active" },
  warn: { pill: "bg-amber-400/15 text-amber-300 ring-amber-300/25", dot: "bg-amber-300" },
  danger: { pill: "bg-rose-400/15 text-rose-300 ring-rose-300/25", dot: "bg-rose-300" },
};

function NavItem({ to, icon: Icon, children, end, count, tone = "info", hint, collapsed, active }) {
  const badge = BADGE[tone];
  return (
    <NavLink
      to={to}
      end={end}
      title={collapsed ? (count > 0 ? `${children} · ${count} ${hint ?? ""}`.trim() : children) : undefined}
      className={({ isActive: routeActive }) => {
        const isActive = active ?? routeActive;
        return cn(
          "group relative flex h-10 items-center gap-2.5 rounded-xl text-[0.84375rem] font-medium transition-colors duration-150",
          collapsed ? "justify-center px-0" : "pr-2.5 pl-1.5",
          isActive
            ? "bg-linear-to-r from-white/[0.13] to-white/[0.04] text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]"
            : "text-nav-text hover:bg-white/[0.05] hover:text-white",
        );
      }}
      aria-current={active === undefined ? undefined : active ? "page" : false}
    >
      {({ isActive: routeActive }) => {
        const isActive = active ?? routeActive;
        return (
        <>
          {isActive && !collapsed && (
            <span className="absolute inset-y-2.5 -left-4 w-[3px] rounded-r-full bg-nav-active shadow-[0_0_10px_1px] shadow-nav-active/70" aria-hidden />
          )}
          <span
            className={cn(
              "inline-flex size-7 shrink-0 items-center justify-center rounded-lg transition-all duration-150",
              isActive
                ? "bg-linear-to-br from-accent to-[#3b6cf0] text-white shadow-[0_6px_14px_-4px] shadow-accent/80 ring-1 ring-white/15"
                : "text-nav-text/85 group-hover:bg-white/[0.06] group-hover:text-white",
            )}
          >
            <Icon className="size-[1.0625rem]" aria-hidden />
          </span>
          <span className={cn("truncate", collapsed && "sr-only")}>{children}</span>
          {count > 0 && !collapsed && (
            <span className={cn("ml-auto rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold tabular-nums ring-1 ring-inset", badge.pill)} title={hint ? `${count} ${hint}` : undefined}>
              {count}
            </span>
          )}
          {count > 0 && collapsed && <span className={cn("absolute top-1.5 right-2.5 size-2 rounded-full ring-2 ring-nav", badge.dot)} aria-hidden />}
        </>
        );
      }}
    </NavLink>
  );
}

function NavGroup({ label, children, collapsed }) {
  return (
    <div className="flex flex-col gap-0.5">
      {collapsed ? (
        <div className="mx-3 my-3 h-px bg-nav-line" aria-hidden />
      ) : (
        <p className="flex items-center gap-2 px-2 pt-5 pb-2 text-[0.65625rem] font-semibold tracking-[0.14em] text-nav-text/55 uppercase">
          {label}
          <span className="h-px flex-1 bg-linear-to-r from-nav-line to-transparent" aria-hidden />
        </p>
      )}
      {children}
    </div>
  );
}

function CompanySwitcher({ collapsed = false }) {
  const { companies } = useAuth();
  const { company, setCompanyId } = useActiveCompany();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, setOpen);

  if (!companies.length) {
    return collapsed ? null : <p className="rounded-lg px-3 py-2 text-xs text-nav-text ring-1 ring-nav-line">No companies yet</p>;
  }

  const pick = (c) => {
    setCompanyId(c.id);
    setOpen(false);
    // Stay on the same section (e.g. Employees) in the newly picked company.
    const m = location.pathname.match(/^\/c\/\d+\/([^/]+)/);
    if (m) navigate(companyPath(c.id, m[1]));
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={collapsed ? company?.name : undefined}
        className={cn(
          "relative flex w-full items-center gap-3 overflow-hidden rounded-xl text-left ring-1 ring-white/[0.09] transition-colors hover:bg-white/[0.07] hover:ring-white/15",
          collapsed ? "justify-center p-1.5" : "bg-white/[0.045] px-2.5 py-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/0.05)]",
        )}
      >
        {!collapsed && company && (
          <span className="pointer-events-none absolute inset-y-0 left-0 w-24 opacity-30" style={{ backgroundImage: `radial-gradient(circle at 0% 50%, ${company.color}, transparent 70%)` }} aria-hidden />
        )}
        <CompanyAvatar company={company} size="md" className="relative shadow-[0_4px_10px_-3px_rgb(0_0_0/0.5)] ring-1 ring-white/20" />
        {!collapsed && (
          <>
            <span className="relative min-w-0 flex-1">
              <span className="block truncate text-[0.8125rem] font-semibold text-white">{company?.name ?? "Pick a company"}</span>
              <span className="block truncate text-[0.6875rem] text-nav-text">
                {company ? `${officeOf(company).short} office` : "No company picked"}
                {companies.length > 1 ? ` · ${companies.length} companies` : ""}
              </span>
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-nav-text" aria-hidden />
          </>
        )}
      </button>

      {open && (
        <ul
          role="listbox"
          className={cn(
            "absolute z-50 max-h-80 w-64 overflow-auto rounded-xl border border-line bg-surface p-1.5 text-ink shadow-pop scroll-thin",
            collapsed ? "top-0 left-full ml-3" : "top-full left-0 mt-2",
          )}
        >
          <li className="px-2.5 pt-1 pb-1.5 text-[0.6875rem] font-semibold tracking-wider text-faint uppercase">Companies</li>
          {companies.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                role="option"
                aria-selected={c.id === company?.id}
                onClick={() => pick(c)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[0.8125rem] hover:bg-paper",
                  c.id === company?.id && "bg-accent-soft font-semibold text-accent",
                )}
              >
                <CompanyAvatar company={c} size="sm" />
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                {c.id === company?.id && <Check className="size-4 shrink-0" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function UserCard({ collapsed }) {
  const { user, isSuperAdmin, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, setOpen);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={collapsed ? user?.name : undefined}
        className={cn(
          "flex w-full items-center gap-3 rounded-xl text-left transition-colors",
          collapsed ? "justify-center p-1.5 hover:bg-white/[0.06]" : "bg-white/[0.045] px-2.5 py-2.5 ring-1 ring-white/[0.08] hover:bg-white/[0.08]",
          open && "bg-white/[0.08]",
        )}
      >
        <span className="relative shrink-0">
          <Avatar name={user?.name} size="md" solid />
          <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full bg-emerald-400 ring-2 ring-nav" aria-hidden />
        </span>
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[0.8125rem] font-semibold text-white">{user?.name}</span>
              <span className="mt-0.5 inline-flex rounded-md bg-white/[0.08] px-1.5 py-px text-[0.65625rem] font-semibold tracking-wide text-nav-text">
                {isSuperAdmin ? "Super admin" : "HR"}
              </span>
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-nav-text" aria-hidden />
          </>
        )}
      </button>
      {open && <AccountMenu className={collapsed ? "bottom-0 left-full ml-3" : "bottom-full left-0 mb-2"} onClose={() => setOpen(false)} user={user} isSuperAdmin={isSuperAdmin} logout={logout} />}
    </div>
  );
}

function AccountMenu({ className, onClose, user, isSuperAdmin, logout }) {
  const panel = useAccountPanel();
  return (
    <div role="menu" className={cn("absolute z-50 w-60 rounded-xl border border-line bg-surface p-1.5 text-ink shadow-pop", className)}>
      <div className="flex items-center gap-3 px-2.5 py-2">
        <Avatar name={user?.name} size="md" />
        <div className="min-w-0">
          <p className="truncate text-[0.8125rem] font-semibold">{user?.name}</p>
          <p className="truncate text-xs text-muted">{user?.email}</p>
        </div>
      </div>
      <p className="mx-2.5 mb-1 inline-flex rounded-md bg-accent-soft px-2 py-0.5 text-[0.6875rem] font-semibold text-accent">{isSuperAdmin ? "Super admin" : "HR"}</p>
      <div className="my-1 h-px bg-line" />
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onClose();
          panel.open();
        }}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[0.8125rem] hover:bg-paper"
      >
        <UserRound className="size-4 text-muted" aria-hidden />
        <span className="flex-1 text-left">My account</span>
        <span className="text-[0.6875rem] text-faint">{isSuperAdmin ? "Info" : "View"}</span>
      </button>
      <Link to="/account" role="menuitem" onClick={onClose} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[0.8125rem] hover:bg-paper">
        <KeyRound className="size-4 text-muted" aria-hidden />
        Change password
      </Link>
      <button
        type="button"
        role="menuitem"
        onClick={() => logout.mutate()}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[0.8125rem] text-danger hover:bg-danger-soft"
      >
        <LogOut className="size-4" aria-hidden />
        Sign out
      </button>
    </div>
  );
}

/**
 * Every profile lives at /employees/:id, so on a profile the sidebar asks whose it is:
 * "candidate" lights Candidates, "employee" lights Employees, "loading" lights neither yet.
 * Shares the profile page's query, so it costs no extra request.
 */
function useProfileKind(companyId) {
  const { pathname } = useLocation();
  const employeeId = companyId ? pathname.match(new RegExp(`^/c/${companyId}/employees/(\\d+)`))?.[1] : undefined;
  const q = useQuery({
    queryKey: ["employee", companyId, employeeId],
    queryFn: () => api.get(`/companies/${companyId}/employees/${employeeId}`),
    enabled: Boolean(employeeId),
  });
  if (!employeeId) return null;
  if (!q.data) return "loading";
  return q.data.data.status === "candidate" ? "candidate" : "employee";
}

function Sidebar({ collapsed = false, onToggle, onClose }) {
  const { isSuperAdmin } = useAuth();
  const { company } = useActiveCompany();
  const stats = useQuery({
    queryKey: ["stats", company?.id],
    queryFn: () => api.get(`/companies/${company.id}/stats`),
    enabled: Boolean(company),
    staleTime: 60_000,
  });
  const s = stats.data?.data;
  const p = (rest) => companyPath(company.id, rest);
  const reminders = useNotifications().data?.items ?? [];
  const mine = (kinds) => reminders.filter((r) => r.company_id === company?.id && kinds.includes(r.kind)).reduce((n, r) => n + r.count, 0);
  const profileOf = useProfileKind(company?.id);

  return (
    <div className="relative flex h-full flex-col bg-sidebar">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        <div className="absolute -top-28 -left-20 size-72 rounded-full bg-accent/25 blur-3xl" />
        <div className="absolute -bottom-32 -right-24 size-64 rounded-full bg-nav-active/10 blur-3xl" />
      </div>
      <div className={cn("relative flex h-16 shrink-0 items-center", collapsed ? "justify-center px-2" : "justify-between gap-2 pr-3 pl-5")}>
        {collapsed && onToggle ? (
          // Collapsed: the logo is the expand button; hovering swaps the mark for the panel icon.
          <button
            type="button"
            onClick={onToggle}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="group/toggle relative inline-flex size-11 cursor-pointer items-center justify-center rounded-xl transition-colors hover:bg-white/[0.08] focus-visible:bg-white/[0.08]"
          >
            <LogoMark light className="h-7 transition-all duration-200 group-hover/toggle:scale-75 group-hover/toggle:opacity-0 group-focus-visible/toggle:scale-75 group-focus-visible/toggle:opacity-0" />
            <PanelLeftOpen
              className="absolute size-5 scale-75 text-white opacity-0 transition-all duration-200 group-hover/toggle:scale-100 group-hover/toggle:opacity-100 group-focus-visible/toggle:scale-100 group-focus-visible/toggle:opacity-100"
              aria-hidden
            />
          </button>
        ) : (
          <Link to="/" aria-label="Home" className="min-w-0">
            <Logo light showName={!collapsed} />
          </Link>
        )}
        {!collapsed && onToggle && (
          <button
            type="button"
            onClick={onToggle}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-nav-text/70 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:bg-white/[0.08] focus-visible:text-white"
          >
            <PanelLeftClose className="size-[1.125rem]" aria-hidden />
          </button>
        )}
        {onClose && (
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-nav-text hover:bg-white/10 hover:text-white" aria-label="Close menu">
            <X className="size-5" />
          </button>
        )}
      </div>

      <div className={cn("relative pb-2", collapsed ? "px-3" : "px-4")}>
        <CompanySwitcher collapsed={collapsed} />
      </div>

      <nav className={cn("scroll-thin relative flex-1 overflow-y-auto pb-4", collapsed ? "px-3" : "px-4")} aria-label="Main">
        <NavGroup label="Overview" collapsed={collapsed}>
          <NavItem to="/" end icon={LayoutDashboard} collapsed={collapsed}>
            Home
          </NavItem>
        </NavGroup>
        {company && (
          <>
            <NavGroup label="People" collapsed={collapsed}>
              <NavItem to={p("employees")} icon={Users} collapsed={collapsed} active={profileOf ? profileOf === "employee" : undefined}>
                Employees
              </NavItem>
              <NavItem to={p("candidates")} icon={UserPlus} count={s?.candidates} hint="open" collapsed={collapsed} active={profileOf ? profileOf === "candidate" : undefined}>
                Candidates
              </NavItem>
              {FEATURES.offerLetters && (
                <NavItem to={p("offer-letters")} icon={FileSignature} collapsed={collapsed}>
                  Offer letters
                </NavItem>
              )}
            </NavGroup>
            <NavGroup label="Time & pay" collapsed={collapsed}>
              <NavItem to={p("attendance")} icon={CalendarCheck} count={mine(["attendance_today", "attendance_earlier"]) || undefined} tone="warn" hint="to mark" collapsed={collapsed}>
                Attendance
              </NavItem>
              <NavItem to={p("payroll")} icon={Wallet} collapsed={collapsed}>
                Payroll
              </NavItem>
            </NavGroup>
            <NavGroup label="Operations" collapsed={collapsed}>
              <NavItem to={p("assets")} icon={Package} collapsed={collapsed}>
                Assets
              </NavItem>
              <NavItem to={p("exits")} icon={DoorOpen} count={s?.on_notice} tone="danger" hint="on notice" collapsed={collapsed}>
                Exits
              </NavItem>
              <NavItem to={p("settings")} icon={Settings2} collapsed={collapsed}>
                Company setup
              </NavItem>
            </NavGroup>
          </>
        )}
        {isSuperAdmin && (
          <NavGroup label="Admin" collapsed={collapsed}>
            <NavItem to="/admin/companies" icon={Building2} collapsed={collapsed}>
              Companies
            </NavItem>
            <NavItem to="/admin/hr-accounts" icon={UserCog} collapsed={collapsed}>
              HR accounts
            </NavItem>
          </NavGroup>
        )}
      </nav>

      <div className={cn("relative flex shrink-0 flex-col gap-1 border-t border-nav-line py-3", collapsed ? "px-3" : "px-4")}>
        <UserCard collapsed={collapsed} />
      </div>
    </div>
  );
}

function EmployeeSearch() {
  const { company } = useActiveCompany();
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, setOpen);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const results = useQuery({
    queryKey: ["employee-search", company?.id, debounced],
    queryFn: ({ signal }) =>
      api.get(`/companies/${company.id}/employees`, {
        query: { q: debounced, pageSize: 6, status: "all" },
        signal,
      }),
    enabled: Boolean(company && debounced.length >= 2),
  });

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!company) return <div className="flex-1" />;
  const go = (e) => {
    setOpen(false);
    setQ("");
    navigate(companyPath(company.id, `employees/${e.id}`));
  };
  const rows = results.data?.data ?? [];
  // Enter opens the first match.
  const openFirst = () => rows[0] && debounced === q.trim() && go(rows[0]);

  return (
    <div ref={ref} className="group relative w-full max-w-xl">
      <Search
        className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-faint group-focus-within:text-accent"
        aria-hidden
      />
      <input
        type="search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        ref={inputRef}
        onKeyDown={(e) => e.key === "Enter" && openFirst()}
        placeholder={typeof window !== "undefined" && window.innerWidth < 640 ? "Search…" : "Search people…"}
        aria-label="Search employees"
        className="h-10 w-full rounded-lg border border-transparent bg-paper pr-3 pl-10 sm:pr-14 text-[0.84375rem] text-ink outline-none transition-colors placeholder:text-faint hover:border-line focus:border-accent focus:bg-surface focus:ring-3 focus:ring-accent/12 [&::-webkit-search-cancel-button]:hidden"
      />
      <kbd className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded-md border border-line bg-surface px-1.5 py-0.5 font-sans text-[0.6875rem] font-medium text-faint sm:block group-focus-within:hidden">
        ⌘K
      </kbd>
      {open && debounced.length >= 2 && (
        <div className="absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
          <p className="px-3 pt-2 text-[0.6875rem] font-semibold tracking-wider text-faint uppercase">
            People in {company.name}
          </p>
          {results.isPending ? (
            <p className="px-3 py-3 text-[0.8125rem] text-muted">Searching…</p>
          ) : rows.length === 0 ? (
            <p className="px-3 py-3 text-[0.8125rem] text-muted">
              No one matches “{debounced}”.
            </p>
          ) : (
            <ul>
              {rows.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => go(e)}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-paper"
                  >
                    <Avatar name={e.full_name} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.8125rem] font-medium">
                        {e.full_name}
                      </span>
                      <span className="block truncate text-xs text-muted">
                        {[e.designation_name, e.employee_code]
                          .filter(Boolean)
                          .join(" · ") || "Candidate"}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Avatar + account menu in the top bar on small screens (the sidebar has it on desktop). */
function MobileUserMenu() {
  const { user, isSuperAdmin, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, setOpen);
  return (
    <div ref={ref} className="relative lg:hidden">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" aria-label="Account" className="rounded-full p-0.5 hover:ring-2 hover:ring-line">
        <Avatar name={user?.name} size="md" />
      </button>
      {open && <AccountMenu className="top-full right-0 mt-2" onClose={() => setOpen(false)} user={user} isSuperAdmin={isSuperAdmin} logout={logout} />}
    </div>
  );
}

export default function AppShell() {
  return (
    <AccountPanelProvider>
      <Shell />
    </AccountPanelProvider>
  );
}

function useCollapsed() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("sidebar-collapsed") === "1";
    } catch {
      return false;
    }
  });
  const toggle = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem("sidebar-collapsed", c ? "0" : "1");
      } catch {
        /* private mode: just don't remember */
      }
      return !c;
    });
  return [collapsed, toggle];
}

// Side padding, and how wide the page may grow: about 1600px on a normal monitor, then wider on
// big and curved ultrawide screens so the page uses the screen instead of a strip in the middle.
// The top bar uses the same width, so the search lines up with the page's left edge.
const GUTTER = "px-4 sm:px-6 lg:px-8 2xl:px-12";
const CONTENT_WIDTH = "mx-auto w-full max-w-[100rem] 3xl:max-w-[125rem] 4xl:max-w-[150rem] 5xl:max-w-[180rem]";

function Shell() {
  const [drawer, setDrawer] = useState(false);
  const [collapsed, toggleCollapsed] = useCollapsed();
  const location = useLocation();
  const [lastPath, setLastPath] = useState(location.pathname);

  // Close the mobile menu after navigating.
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname);
    if (drawer) setDrawer(false);
  }

  return (
    <div className={cn("min-h-dvh transition-[padding] duration-200", collapsed ? "lg:pl-[4.75rem]" : "lg:pl-64")}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>

      <aside className={cn("fixed inset-y-0 left-0 z-30 hidden transition-[width] duration-200 lg:block", collapsed ? "w-[4.75rem]" : "w-64")}>
        <Sidebar collapsed={collapsed} onToggle={toggleCollapsed} />
      </aside>

      <header className={cn("sticky top-0 z-20 border-b border-line bg-surface/85 backdrop-blur-md", GUTTER)}>
        <div className={cn("flex h-16 items-center gap-3", CONTENT_WIDTH)}>
          <button
            type="button"
            onClick={() => setDrawer(true)}
            className="-ml-1.5 rounded-lg p-2 text-muted hover:bg-paper hover:text-ink lg:hidden"
            aria-label="Open menu"
          >
            <Menu className="size-5" />
          </button>
          <Link to="/" className="shrink-0 lg:hidden" aria-label="Home">
            <Logo showName={false} />
          </Link>
          <div className="flex min-w-0 flex-1">
            <EmployeeSearch />
          </div>
          <NotificationsBell />
          <MobileUserMenu />
        </div>
      </header>

      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-nav/50 backdrop-blur-[2px]" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-pop">
            <Sidebar onClose={() => setDrawer(false)} />
          </div>
        </div>
      )}

      <main id="main" className={cn("py-6 lg:py-8", GUTTER)}>
        <div className={CONTENT_WIDTH}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
