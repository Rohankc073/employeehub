import { useCallback, useSyncExternalStore } from "react";
import { useMatch } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";

// The company the user is working in. A /c/:companyId URL always wins; otherwise
// the last company picked in this browser. The server still checks access on every request.
const KEY = "hrms.activeCompanyId";
const listeners = new Set();

function read() {
  try {
    return Number(localStorage.getItem(KEY)) || null;
  } catch {
    return null;
  }
}

let memory = read();

function write(id) {
  try {
    localStorage.setItem(KEY, String(id));
  } catch {
    /* storage unavailable: the choice lasts for this page only */
  }
  memory = id;
  listeners.forEach((l) => l());
}

const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useActiveCompany() {
  const { companies } = useAuth();
  const match = useMatch("/c/:companyId/*");
  const stored = useSyncExternalStore(subscribe, () => memory);
  const fromUrl = match ? Number(match.params.companyId) : null;
  const company = companies.find((c) => c.id === (fromUrl ?? stored)) ?? (fromUrl ? null : companies[0]) ?? null;
  const setCompanyId = useCallback((id) => write(id), []);
  return { company, setCompanyId };
}

/** Builds a path inside the given company, e.g. companyPath(3, "employees") -> "/c/3/employees". */
export const companyPath = (companyId, rest = "") => `/c/${companyId}${rest ? `/${rest}` : ""}`;
