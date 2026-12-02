import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, BellRing, CalendarClock, CalendarX2, Check, CheckCheck, CheckCircle2, Copy, Wallet } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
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
    refetchIntervalInBackground: true, // so a tab left in the background still alerts
    refetchOnWindowFocus: true,
    staleTime: 60 * 1000,
  });
}

const canNotify = () => typeof window !== "undefined" && "Notification" in window;
// Real desktop notifications need an https (or localhost) page and the person's OK.
const desktopReady = () => canNotify() && window.isSecureContext && Notification.permission === "granted";
const SEEN_KEY = "desktop-alerts-shown";
const ALERTS_KEY = "in-app-alerts";

function readSeen() {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || "[]");
  } catch {
    return [];
  }
}
function remember(seen, ids) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, ...ids].slice(-200)));
  } catch {
    /* storage unavailable */
  }
}
function readAlertsOn() {
  try {
    return localStorage.getItem(ALERTS_KEY) === "on";
  } catch {
    return false;
  }
}
function writeAlertsOn(on) {
  try {
    if (on) localStorage.setItem(ALERTS_KEY, "on");
    else localStorage.removeItem(ALERTS_KEY);
  } catch {
    /* storage unavailable */
  }
}

// A short two-note chime, made in the browser (no sound file needed).
let audio = null;
function chime() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
    const t = audio.currentTime;
    [880, 1320].forEach((freq, k) => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t + k * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.25, t + k * 0.18 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + k * 0.18 + 0.4);
      osc.connect(gain).connect(audio.destination);
      osc.start(t + k * 0.18);
      osc.stop(t + k * 0.18 + 0.45);
    });
  } catch {
    /* no sound available */
  }
}

// The tab title shows the unread count, and blinks while a new alert waits in a hidden tab.
const BASE_TITLE = typeof document !== "undefined" ? document.title : "EmployeeHub";
let titleNow = BASE_TITLE;
let blink = null;
function setTitle(t) {
  titleNow = t;
  if (!blink) document.title = t;
}
function blinkTitle(message) {
  if (blink || !document.hidden) return;
  let on = false;
  blink = setInterval(() => {
    on = !on;
    document.title = on ? `🔔 ${message}` : titleNow;
  }, 1000);
  const stop = () => {
    if (document.hidden) return;
    clearInterval(blink);
    blink = null;
    document.title = titleNow;
    document.removeEventListener("visibilitychange", stop);
  };
  document.addEventListener("visibilitychange", stop);
}

/** Mark reminders as read: they drop out of the count straight away and stay read on every device. */
function useMarkRead() {
  const qc = useQueryClient();
  return (ids) => {
    if (!ids.length) return;
    qc.setQueryData(["notifications"], (old) => {
      if (!old?.data) return old;
      const items = old.data.items.map((i) => (ids.includes(i.id) ? { ...i, read: true } : i));
      return { ...old, data: { ...old.data, items, unread: items.filter((i) => !i.read).length } };
    });
    api.post("/notifications/read", { ids }).catch(() => qc.invalidateQueries({ queryKey: ["notifications"] }));
  };
}

/**
 * Alert once for each new "attendance isn't done" reminder: a desktop notification where the
 * browser allows it (https), otherwise, if alerts are on, a chime and a pop-up inside
 * EmployeeHub that stays until it's closed, and a blinking tab title if the tab is hidden.
 */
function useAlerts(items, unread, alertsOn, navigate) {
  useEffect(() => {
    setTitle(unread ? `(${unread}) ${BASE_TITLE}` : BASE_TITLE);
  }, [unread]);

  useEffect(() => {
    const desktop = desktopReady();
    if ((!desktop && !alertsOn) || !items?.length) return;
    const seen = readSeen();
    const fresh = items.filter((i) => i.kind !== "payroll_due" && !i.read && !seen.includes(i.id));
    if (!fresh.length) return;
    remember(seen, fresh.map((i) => i.id));
    if (desktop) {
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
      return;
    }
    chime();
    for (const i of fresh) {
      toast.warning(`${i.title} · ${i.company_name}`, {
        id: i.id,
        description: i.body,
        duration: Infinity,
        closeButton: true,
        action: { label: "Open", onClick: () => navigate(i.link) },
      });
    }
    blinkTitle(fresh[0].title);
  }, [items, alertsOn, navigate]);
}

const FLAG = "chrome://flags/#unsafely-treat-insecure-origin-as-secure";

/** The alerts footer of the bell: one button to turn alerts on, and how they're set up. */
function AlertsFooter({ permission, alertsOn, onDesktop, onAlerts }) {
  const [help, setHelp] = useState(false);
  const box = "mt-1 border-t border-line px-2.5 pt-2.5 pb-1.5";
  const bigButton = "flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-accent-soft px-3 py-2 text-[0.8125rem] font-semibold text-accent hover:bg-accent/10";

  if (desktopReady()) return <p className={cn(box, "text-[0.71875rem] text-faint")}>Desktop alerts are on for this computer.</p>;

  // On an https page the browser can ask straight away.
  if (window.isSecureContext && permission === "default") {
    return (
      <div className={box}>
        <button type="button" onClick={onDesktop} className={bigButton}>
          <BellRing className="size-4" aria-hidden />
          Turn on desktop alerts
        </button>
        <p className="mt-1.5 text-[0.71875rem] text-faint">Get a pop-up on this computer when attendance isn't done by the end of the day.</p>
      </div>
    );
  }

  // Plain http (or desktop pop-ups blocked): alerts inside EmployeeHub, with a sound.
  if (!alertsOn) {
    return (
      <div className={box}>
        <button type="button" onClick={() => onAlerts(true)} className={bigButton}>
          <BellRing className="size-4" aria-hidden />
          Turn on alerts
        </button>
        <p className="mt-1.5 text-[0.71875rem] text-faint">Plays a sound and shows a pop-up when attendance isn't done by the end of the day. Keep EmployeeHub open in a tab.</p>
      </div>
    );
  }

  const copy = async (text, what, el) => {
    if (await copyText(text, el)) toast.success(`${what} copied`);
    else toast.error("Couldn't copy. Select it and copy it by hand.");
  };
  return (
    <div className={box}>
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[0.78125rem] font-semibold text-ok">
          <CheckCircle2 className="size-4" aria-hidden />
          Alerts are on in this browser
        </p>
        <button type="button" onClick={() => onAlerts(false)} className="cursor-pointer rounded-md px-1.5 py-0.5 text-[0.75rem] text-muted hover:bg-paper hover:text-ink">
          Turn off
        </button>
      </div>
      {!window.isSecureContext && canNotify() && (
        <>
          <button type="button" onClick={() => setHelp((v) => !v)} aria-expanded={help} className="mt-1 cursor-pointer text-[0.71875rem] font-medium text-faint hover:text-accent hover:underline">
            Also want pop-ups outside the browser?
          </button>
          {help && (
            <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-4 text-[0.71875rem] text-muted marker:font-semibold marker:text-ink">
              <li>
                Browsers only allow those for https sites. To allow this address, copy this into a new tab and press Enter:
                <CopyLine text={FLAG.replace(/^chrome/, navigator.userAgent.includes("Edg/") ? "edge" : "chrome")} onCopy={(t, el) => copy(t, "Address", el)} />
              </li>
              <li>
                Set it to <span className="font-semibold text-ink">Enabled</span> and paste this address into the box:
                <CopyLine text={window.location.origin} onCopy={(t, el) => copy(t, "Site address", el)} />
              </li>
              <li>Click <span className="font-semibold text-ink">Relaunch</span>, then "Turn on desktop alerts" here.</li>
            </ol>
          )}
        </>
      )}
    </div>
  );
}

function CopyLine({ text, onCopy }) {
  return (
    <span className="mt-1 flex items-center gap-1 rounded-md border border-line bg-paper py-0.5 pr-0.5 pl-2">
      <code className="min-w-0 flex-1 truncate font-mono text-[0.6875rem] text-ink select-all">{text}</code>
      <button type="button" onClick={(e) => onCopy(text, e.currentTarget.parentElement)} aria-label={`Copy ${text}`} title="Copy" className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded text-muted hover:bg-surface hover:text-ink">
        <Copy className="size-3.5" aria-hidden />
      </button>
    </span>
  );
}

export function NotificationsBell() {
  const navigate = useNavigate();
  const btn = useRef(null);
  const [open, setOpen] = useState(false);
  const [permission, setPermission] = useState(canNotify() ? Notification.permission : "unsupported");
  const { data } = useNotifications();
  const items = data?.items ?? [];
  const count = items.filter((i) => !i.read).length;
  const markRead = useMarkRead();
  const [alertsOn, setAlertsOn] = useState(readAlertsOn);
  useAlerts(items, count, alertsOn, navigate);

  const enableDesktop = async () => {
    try {
      setPermission(await Notification.requestPermission());
    } catch {
      /* ignored */
    }
  };
  const toggleAlerts = (on) => {
    writeAlertsOn(on);
    setAlertsOn(on);
    if (!on) return;
    // What's in the bell now is already in front of them: alert only for what comes next.
    remember(readSeen(), items.map((i) => i.id));
    chime();
    toast.success("Alerts are on", { description: "You'll hear this sound and see a pop-up here when attendance isn't done. Keep EmployeeHub open in a tab." });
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
        {count ? <BellRing className="size-[1.125rem]" aria-hidden /> : <Bell className="size-[1.125rem]" aria-hidden />}
        {count > 0 && (
          <span className="absolute top-1.5 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[0.625rem] font-bold text-white ring-2 ring-surface">
            {count > 9 ? "9+" : count}
          </span>
        )}
      </button>
      <MenuPopover anchor={open ? btn.current : null} onClose={() => setOpen(false)} label="Reminders" width={360}>
        <div className="flex items-center justify-between gap-2 px-2.5 pt-1.5 pb-2">
          <div className="min-w-0">
            <p className="text-[0.84375rem] font-bold">Reminders</p>
            {data && <p className="text-[0.71875rem] text-faint">Attendance reminder after {String(data.reminder_hour).padStart(2, "0")}:00 local time</p>}
          </div>
          {count > 0 && (
            <button
              type="button"
              onClick={() => markRead(items.filter((i) => !i.read).map((i) => i.id))}
              className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[0.75rem] font-semibold text-accent hover:bg-accent-soft"
            >
              <CheckCheck className="size-3.5" aria-hidden />
              Mark all as read
            </button>
          )}
        </div>
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
            <CheckCircle2 className="size-6 text-ok" aria-hidden />
            <p className="text-sm font-semibold">You're all caught up</p>
            <p className="text-[0.78125rem] text-muted">Attendance is marked and payroll is done.</p>
          </div>
        ) : (
          <div className="scroll-thin flex max-h-[60vh] flex-col overflow-y-auto">
            {items.map((i) => {
              const Icon = ICON[i.kind] ?? Bell;
              return (
                <div key={i.id} className="group relative flex items-start rounded-lg hover:bg-paper focus-within:bg-paper">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => (setOpen(false), markRead([i.id]), navigate(i.link))}
                    className={cn("flex min-w-0 flex-1 cursor-pointer gap-3 rounded-lg py-2.5 pr-11 pl-2.5 text-left focus:outline-none", i.read && "opacity-55")}
                  >
                    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", i.read ? "bg-paper text-faint" : TONE[i.tone])}>
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-[0.84375rem] font-semibold text-ink">
                        {!i.read && <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-hidden />}
                        {i.title}
                        {i.read && <span className="sr-only"> (read)</span>}
                      </span>
                      <span className="block text-[0.78125rem] text-muted">{i.body}</span>
                      <span className="mt-0.5 block truncate text-[0.71875rem] font-medium text-faint">{i.company_name}</span>
                    </span>
                  </button>
                  {!i.read && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => markRead([i.id])}
                      aria-label={`Mark "${i.title}" as read`}
                      title="Mark as read"
                      className="absolute top-2 right-2 flex size-8 cursor-pointer items-center justify-center rounded-md text-faint hover:bg-surface hover:text-ok focus-visible:text-ok"
                    >
                      <Check className="size-4" aria-hidden />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <AlertsFooter permission={permission} alertsOn={alertsOn} onDesktop={enableDesktop} onAlerts={toggleAlerts} />
      </MenuPopover>
    </>
  );
}
