import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./AuthProvider";
import { ErrorState, PageLoader } from "@/components/ui/States";

export function RequireAuth() {
  const { status, error, retry } = useAuth();
  const location = useLocation();

  if (status === "loading") return <PageLoader />;
  if (status === "error") return <ErrorState error={error} onRetry={retry} />;
  if (status === "anonymous") return <Navigate to="/login" replace state={{ from: location }} />;
  return <Outlet />;
}

export function RequireRole({ role }) {
  const { user } = useAuth();
  if (user?.role !== role) return <Navigate to="/" replace />;
  return <Outlet />;
}

export function RedirectIfAuthed({ children }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading") return <PageLoader />;
  if (status === "authenticated") return <Navigate to={location.state?.from?.pathname || "/"} replace />;
  return children;
}
