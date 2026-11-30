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
  Sparkles,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "@/auth/AuthProvider";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { companyPath, useActiveCompany } from "@/lib/activeCompany";
import { Avatar } from "@/components/ui/Avatar";
import { CompanyAvatar } from "@/components/ui/CompanyTab";
import { Logo } from "@/components/ui/Logo";
import { AssistantProvider, useAssistant } from "@/assistant/AssistantProvider";
import { FEATURES } from "@/lib/features";
import { AssistantPanel } from "@/assistant/AssistantPanel";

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

function NavItem({ to, icon: Icon, children, end, count, collapsed }) {
  return (
    <NavLink
      to={to}
      end={end}
      title={collapsed ? children : undefined}
      className={({ isActive }) =>
        cn(
          "group relative flex h-10 items-center gap-3 rounded-lg text-[13.5px] font-medium transition-colors",
          collapsed ? "justify-center px-0" : "px-3",
          isActive
            ? "bg-white/[0.09] text-white before:absolute before:inset-y-2.5 before:-left-3 before:w-[3px] before:rounded-r-full before:bg-nav-active"
            : "text-nav-text hover:bg-white/[0.05] hover:text-white",
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon
            className={cn("size-[18px] shrink-0 transition-colors", isActive ? "text-nav-active" : "text-nav-text/80 group-hover:text-white")}
            aria-hidden
          />
          <span className={cn("truncate", collapsed && "sr-only")}>{children}</span>
          {count > 0 && !collapsed && (
            <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white tabular-nums">{count}</span>
          )}
          {count > 0 && collapsed && <span className="absolute top-2 right-3 size-1.5 rounded-full bg-nav-active" aria-hidden />}
        </>
      )}
    </NavLink>
  );
}

function NavGroup({ label, children, collapsed }) {
  return (
    <div className="flex flex-col gap-0.5">
      {collapsed ? (
        <div className="mx-3 my-3 h-px bg-nav-line" aria-hidden />
      ) : (
        <p className="px-3 pt-5 pb-2 text-[10.5px] font-semibold tracking-[0.12em] text-nav-text/60 uppercase">{label}</p>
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
          "flex w-full items-center gap-3 rounded-xl text-left ring-1 ring-nav-line transition-colors hover:bg-white/[0.06]",
          collapsed ? "justify-center p-1.5" : "bg-white/[0.03] px-2.5 py-2",
        )}
      >
        <CompanyAvatar company={company} size="md" />
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold text-white">{company?.name ?? "Pick a company"}</span>
              <span className="block text-[11px] text-nav-text">
                {companies.length > 1 ? `Switch · ${companies.length} companies` : "Your company"}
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
          <li className="px-2.5 pt-1 pb-1.5 text-[11px] font-semibold tracking-wider text-faint uppercase">Companies</li>
          {companies.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                role="option"
                aria-selected={c.id === company?.id}
                onClick={() => pick(c)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-paper",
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

function AskButton() {
  const { setOpen } = useAssistant();
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label="Ask AI"
      title="Ask AI about your people"
      className="flex h-10 shrink-0 items-center gap-2 rounded-lg bg-accent-soft px-3 text-[13px] font-semibold text-accent transition-colors hover:bg-accent/10"
    >
      <Sparkles className="size-4" aria-hidden />
      <span className="hidden md:inline">Ask AI</span>
    </button>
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
        className={cn("flex w-full items-center gap-3 rounded-xl text-left transition-colors hover:bg-white/[0.06]", collapsed ? "justify-center p-1.5" : "px-2 py-2")}
      >
        <Avatar name={user?.name} size="md" solid />
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold text-white">{user?.name}</span>
              <span className="block truncate text-[11px] text-nav-text">{isSuperAdmin ? "Super admin" : "HR"}</span>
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
  return (
    <div role="menu" className={cn("absolute z-50 w-60 rounded-xl border border-line bg-surface p-1.5 text-ink shadow-pop", className)}>
      <div className="flex items-center gap-3 px-2.5 py-2">
        <Avatar name={user?.name} size="md" />
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold">{user?.name}</p>
          <p className="truncate text-xs text-muted">{user?.email}</p>
        </div>
      </div>
      <p className="mx-2.5 mb-1 inline-flex rounded-md bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">{isSuperAdmin ? "Super admin" : "HR"}</p>
      <div className="my-1 h-px bg-line" />
      <Link to="/account" role="menuitem" onClick={onClose} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] hover:bg-paper">
        <KeyRound className="size-4 text-muted" aria-hidden />
        Change password
      </Link>
      <button
        type="button"
        role="menuitem"
        onClick={() => logout.mutate()}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-danger hover:bg-danger-soft"
      >
        <LogOut className="size-4" aria-hidden />
        Sign out
      </button>
    </div>
  );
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

  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className={cn("flex h-16 shrink-0 items-center", collapsed ? "justify-center px-2" : "justify-between px-5")}>
        <Link to="/" aria-label="Home">
          <Logo light showName={!collapsed} />
        </Link>
        {onClose && (
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-nav-text hover:bg-white/10 hover:text-white" aria-label="Close menu">
            <X className="size-5" />
          </button>
        )}
      </div>

      <div className={cn("pb-2", collapsed ? "px-3" : "px-4")}>
        <CompanySwitcher collapsed={collapsed} />
      </div>

      <nav className={cn("scroll-thin flex-1 overflow-y-auto pb-4", collapsed ? "px-3" : "px-4")} aria-label="Main">
        <NavGroup label="Overview" collapsed={collapsed}>
          <NavItem to="/" end icon={LayoutDashboard} collapsed={collapsed}>
            Home
          </NavItem>
        </NavGroup>
        {company && (
          <>
            <NavGroup label="People" collapsed={collapsed}>
              <NavItem to={p("employees")} icon={Users} collapsed={collapsed}>
                Employees
              </NavItem>
              <NavItem to={p("candidates")} icon={UserPlus} count={s?.candidates} collapsed={collapsed}>
                Candidates
              </NavItem>
              {FEATURES.offerLetters && (
                <NavItem to={p("offer-letters")} icon={FileSignature} collapsed={collapsed}>
                  Offer letters
                </NavItem>
              )}
            </NavGroup>
            <NavGroup label="Time & pay" collapsed={collapsed}>
              <NavItem to={p("attendance")} icon={CalendarCheck} count={mine(["attendance_today", "attendance_earlier"]) || undefined} collapsed={collapsed}>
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
              <NavItem to={p("exits")} icon={DoorOpen} count={s?.on_notice} collapsed={collapsed}>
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

      <div className={cn("flex shrink-0 flex-col gap-1 border-t border-nav-line py-3", collapsed ? "px-3" : "px-4")}>
        <UserCard collapsed={collapsed} />
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            className={cn(
              "flex h-9 items-center gap-3 rounded-lg text-[13px] font-medium text-nav-text transition-colors hover:bg-white/[0.05] hover:text-white",
              collapsed ? "justify-center" : "px-3",
            )}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeftOpen className="size-[18px]" aria-hidden /> : <PanelLeftClose className="size-[18px]" aria-hidden />}
            {!collapsed && "Collapse"}
          </button>
        )}
      </div>
    </div>
  );
}

function EmployeeSearch() {
  const { company } = useActiveCompany();
  const { ask } = useAssistant();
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

  const isQuestion =
    debounced.split(/\s+/).length >= 3 || debounced.includes("?");
  const results = useQuery({
    queryKey: ["employee-search", company?.id, debounced],
    queryFn: ({ signal }) =>
      api.get(`/companies/${company.id}/employees`, {
        query: { q: debounced, pageSize: 6, status: "all" },
        signal,
      }),
    enabled: Boolean(company && debounced.length >= 2 && !isQuestion),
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

  const askIt = () => {
    if (!q.trim()) return;
    ask(q);
    setQ("");
    setOpen(false);
  };

  if (!company) return <div className="flex-1" />;
  const go = (e) => {
    setOpen(false);
    setQ("");
    navigate(companyPath(company.id, `employees/${e.id}`));
  };
  const rows = results.data?.data ?? [];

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
        onKeyDown={(e) => e.key === "Enter" && askIt()}
        placeholder="Search people or ask AI…"
        aria-label="Search employees"
        className="h-10 w-full rounded-lg border border-transparent bg-paper pr-14 pl-10 text-[13.5px] text-ink outline-none transition-colors placeholder:text-faint hover:border-line focus:border-accent focus:bg-surface focus:ring-3 focus:ring-accent/12 [&::-webkit-search-cancel-button]:hidden"
      />
      <kbd className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded-md border border-line bg-surface px-1.5 py-0.5 font-sans text-[11px] font-medium text-faint sm:block group-focus-within:hidden">
        ⌘K
      </kbd>
      {open && debounced.length >= 2 && (
        <div className="absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
          <button
            type="button"
            onClick={askIt}
            className="flex w-full items-center gap-2.5 border-b border-line px-3 py-2.5 text-left text-[13px] hover:bg-accent-soft"
          >
            <Sparkles className="size-4 shrink-0 text-accent" aria-hidden />
            <span className="min-w-0 flex-1 truncate">
              Ask: <span className="font-medium">{q}</span>
            </span>
            <span className="text-[11px] text-faint">Enter</span>
          </button>
          {!isQuestion && (
            <p className="px-3 pt-2 text-[11px] font-semibold tracking-wider text-faint uppercase">
              People in {company.name}
            </p>
          )}
          {isQuestion ? null : results.isPending ? (
            <p className="px-3 py-3 text-[13px] text-muted">Searching…</p>
          ) : rows.length === 0 ? (
            <p className="px-3 py-3 text-[13px] text-muted">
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
                      <span className="block truncate text-[13px] font-medium">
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
    <AssistantProvider>
      <Shell />
      <AssistantPanel />
    </AssistantProvider>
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
    <div className={cn("min-h-dvh transition-[padding] duration-200", collapsed ? "lg:pl-[76px]" : "lg:pl-64")}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>

      <aside className={cn("fixed inset-y-0 left-0 z-30 hidden transition-[width] duration-200 lg:block", collapsed ? "w-[76px]" : "w-64")}>
        <Sidebar collapsed={collapsed} onToggle={toggleCollapsed} />
      </aside>

      <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-surface/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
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
        <AskButton />
        <MobileUserMenu />
      </header>

      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-nav/50 backdrop-blur-[2px]" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-pop">
            <Sidebar onClose={() => setDrawer(false)} />
          </div>
        </div>
      )}

      <main id="main" className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8 2xl:px-12">
        <Outlet />
      </main>
    </div>
  );
}
