import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useAuth } from "@/auth/AuthProvider";

const Ctx = createContext(null);
const KEY = "hrms.assistant.v1";

function load(userId) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
    return saved?.userId === userId ? saved.messages : [];
  } catch {
    return [];
  }
}

/** Chat state for "Ask AI". Kept for this browser tab only. */
export function AssistantProvider({ children }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState(() => load(user?.id));
  const status = useQuery({ queryKey: ["assistant-status"], queryFn: () => api.get("/assistant/status"), staleTime: 5 * 60_000, enabled: Boolean(user) });

  useEffect(() => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ userId: user?.id, messages: messages.slice(-30) }));
    } catch {
      /* storage unavailable */
    }
  }, [messages, user?.id]);

  const send = useMutation({
    mutationFn: (history) =>
      api.post("/assistant", { messages: history.filter((m) => !m.error).slice(-12).map((m) => ({ role: m.role, text: m.text.slice(0, 1000) })) }),
    onSuccess: ({ data }) => setMessages((m) => [...m, { role: "assistant", text: data.answer, cards: data.cards, mode: data.mode, notice: data.notice }]),
    onError: (err) => setMessages((m) => [...m, { role: "assistant", text: err.message, error: true }]),
  });

  const ask = useCallback(
    (text) => {
      const q = text.trim();
      if (!q || send.isPending) return;
      setOpen(true);
      const next = [...messages, { role: "user", text: q }];
      setMessages(next);
      send.mutate(next);
    },
    [send, messages]
  );

  const value = useMemo(
    () => ({
      open,
      setOpen,
      messages,
      ask,
      busy: send.isPending,
      clear: () => setMessages([]),
      aiEnabled: Boolean(status.data?.data?.ai_enabled),
    }),
    [open, messages, ask, send.isPending, status.data]
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAssistant() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAssistant must be used inside <AssistantProvider>");
  return ctx;
}
