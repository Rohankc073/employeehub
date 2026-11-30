import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Bell, BellRing, CalendarClock, CalendarX2, CheckCircle2, Wallet } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { MenuPopover } from "@/components/ui/MenuPopover";

const ICON = { attendance_today: CalendarClock, attendance_earlier: CalendarX2, payroll_due: Wallet };
const TONE = {
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  info: "bg-info-soft text-info",
};

/** Reminders for HR, refreshed every few minutes. */
export function useNotifications() {
  return useQuery({
    queryKey: ["notifications"],
    queryFn: () => api.get("/notifications"),
    select: (r) => r.data,
    refetchInterval: 5 * 60 * 1000,
    refetchOnWindowFocus: true,
    staleTime: 60 * 1000,
  });
}

const canNotify = () => typeof window !== "undefined" && "Notification" in window;
const SEEN_KEY = "desktop-alerts-shown";

function readSeen() {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || "[]");
  } catch {
    return [];
  }
}

/** Show a desktop notification once for each new "today isn't done" reminder. */
function useDesktopAlerts(items, navigate) {
  useEffect(() => {
    if (!canNotify() || Notification.permission !== "granted" || !items?.length) return;
    const seen = readSeen();
    const fresh = items.filter((i) => i.kind !== "payroll_due" && !seen.includes(i.id));
    for (const i of fresh) {
      try {
        const n = new Notification(`${i.title} · ${i.company_name}`, { body: i.body, tag: i.id, icon: "/favicon.svg" });
        n.onclick = () => {
          window.focus();
          navigate(i.link);
          n.close();
        };
      } catch {
        // Some browsers only allow notifications from a service worker; the bell still shows it.
      }
    }
    if (fresh.length) {
      try {
        localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, ...fresh.map((i) => i.id)].slice(-200)));
      } catch {
        /* storage unavailable */
      }
    }
  }, [items, navigate]);
}

export function NotificationsBell() {
  const navigate = useNavigate();
  const btn = useRef(null);
  const [open, setOpen] = useState(false);
  const [permission, setPermission] = useState(canNotify() ? Notification.permission : "unsupported");
  const { data } = useNotifications();
  const items = data?.items ?? [];
  const count = items.length;
  useDesktopAlerts(items, navigate);

  const enable = async () => {
    try {
      setPermission(await Notification.requestPermission());
    } catch {
      /* ignored */
    }
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={count ? `Reminders, ${count} new` : "Reminders"}
        aria-haspopup="menu"
        aria-expanded={open}
        className="relative flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted transition-colors hover:bg-paper hover:text-ink"
      >
        {count ? <BellRing className="size-[18px]" aria-hidden /> : <Bell className="size-[18px]" aria-hidden />}
        {count > 0 && (
          <span className="absolute top-1.5 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white ring-2 ring-surface">
            {count > 9 ? "9+" : count}
          </span>
        )}
      </button>
      <MenuPopover anchor={open ? btn.current : null} onClose={() => setOpen(false)} label="Reminders" width={360}>
        <div className="flex items-center justify-between px-2.5 pt-1.5 pb-2">
          <p className="text-[13.5px] font-bold">Reminders</p>
          {data && <p className="text-[11.5px] text-faint">Attendance reminder after {String(data.reminder_hour).padStart(2, "0")}:00 UAE time</p>}
        </div>
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
            <CheckCircle2 className="size-6 text-ok" aria-hidden />
            <p className="text-sm font-semibold">You're all caught up</p>
            <p className="text-[12.5px] text-muted">Attendance is marked and payroll is done.</p>
          </div>
        ) : (
          <div className="scroll-thin flex max-h-[60vh] flex-col overflow-y-auto">
            {items.map((i) => {
              const Icon = ICON[i.kind] ?? Bell;
              return (
                <button
                  key={i.id}
                  type="button"
                  role="menuitem"
                  onClick={() => (setOpen(false), navigate(i.link))}
                  className="flex w-full cursor-pointer gap-3 rounded-lg px-2.5 py-2.5 text-left hover:bg-paper focus:bg-paper focus:outline-none"
                >
                  <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", TONE[i.tone])}>
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13.5px] font-semibold text-ink">{i.title}</span>
                    <span className="block text-[12.5px] text-muted">{i.body}</span>
                    <span className="mt-0.5 block truncate text-[11.5px] font-medium text-faint">{i.company_name}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {permission === "default" && (
          <div className="mt-1 border-t border-line px-2.5 pt-2.5 pb-1.5">
            <button type="button" onClick={enable} className="w-full cursor-pointer rounded-lg bg-accent-soft px-3 py-2 text-[13px] font-semibold text-accent hover:bg-accent/10">
              Turn on desktop alerts
            </button>
            <p className="mt-1.5 text-[11.5px] text-faint">Get a pop-up on this computer when attendance isn't done by the end of the day.</p>
          </div>
        )}
      </MenuPopover>
    </>
  );
}
