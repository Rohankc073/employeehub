import { createContext, useContext, useEffect, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, setCsrfToken, setUnauthorizedHandler } from "@/lib/api";

const SESSION_KEY = ["session"];
const AuthContext = createContext(null);

async function fetchSession() {
  try {
    return await api.get("/auth/session");
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

export function AuthProvider({ children }) {
  const qc = useQueryClient();
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: fetchSession, staleTime: 5 * 60 * 1000, retry: 1 });

  useEffect(() => {
    setCsrfToken(session.data?.csrfToken ?? null);
  }, [session.data]);

  useEffect(() => {
    // Any 401 mid-session (expired, signed out elsewhere) drops back to the login screen.
    setUnauthorizedHandler(() => {
      setCsrfToken(null);
      qc.setQueryData(SESSION_KEY, null);
    });
  }, [qc]);

  const login = useMutation({
    mutationFn: (credentials) => api.post("/auth/login", credentials),
    onSuccess: (data) => {
      setCsrfToken(data.csrfToken);
      qc.setQueryData(SESSION_KEY, data);
    },
  });

  const logout = useMutation({
    mutationFn: () => api.post("/auth/logout"),
    onSettled: () => {
      setCsrfToken(null);
      qc.clear();
      qc.setQueryData(SESSION_KEY, null);
    },
  });

  const value = useMemo(
    () => ({
      status: session.isPending ? "loading" : session.isError ? "error" : session.data ? "authenticated" : "anonymous",
      error: session.error,
      retry: session.refetch,
      user: session.data?.user ?? null,
      companies: session.data?.companies ?? [],
      isSuperAdmin: session.data?.user?.role === "super_admin",
      refreshSession: () => qc.invalidateQueries({ queryKey: SESSION_KEY }),
      login,
      logout,
    }),
    [session.isPending, session.isError, session.data, session.error, session.refetch, qc, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
