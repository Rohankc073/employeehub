import { Suspense, lazy } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { AuthProvider } from "@/auth/AuthProvider";
import { RedirectIfAuthed, RequireAuth, RequireRole } from "@/auth/guards";
import { PageLoader } from "@/components/ui/States";
import { ConfirmProvider } from "@/components/ui/ConfirmDialog";
import AppShell from "@/layouts/AppShell";
import { FEATURES } from "@/lib/features";
import LoginPage from "@/pages/LoginPage";

// Route-level code splitting keeps the first load small.
const OverviewPage = lazy(() => import("@/pages/OverviewPage"));
const AccountPage = lazy(() => import("@/pages/AccountPage"));
const NotFoundPage = lazy(() => import("@/pages/NotFoundPage"));
const CompaniesPage = lazy(() => import("@/pages/admin/CompaniesPage"));
const HrAccountsPage = lazy(() => import("@/pages/admin/HrAccountsPage"));
const CompanyRoute = lazy(() => import("@/pages/company/CompanyRoute"));
const EmployeesPage = lazy(() => import("@/pages/company/EmployeesPage"));
const EmployeeProfilePage = lazy(() => import("@/pages/company/EmployeeProfilePage"));
const CompanySetupPage = lazy(() => import("@/pages/company/CompanySetupPage"));
const AssetsPage = lazy(() => import("@/pages/company/assets/AssetsPage"));
const AssetDetailPage = lazy(() => import("@/pages/company/assets/AssetDetailPage"));
const ExitsPage = lazy(() => import("@/pages/company/ExitsPage"));
const AttendancePage = lazy(() => import("@/pages/company/attendance/AttendancePage"));
const PayrollPage = lazy(() => import("@/pages/company/payroll/PayrollPage"));
const PayslipPage = lazy(() => import("@/pages/company/payroll/PayslipPage"));
const OfferLettersPage = lazy(() => import("@/pages/company/offers/OfferLettersPage"));
const TemplateEditorPage = lazy(() => import("@/pages/company/offers/TemplateEditorPage"));
const LetterPage = lazy(() => import("@/pages/company/offers/LetterPage"));

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (count, err) => err?.status >= 500 && count < 2,
    },
  },
});


export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ConfirmProvider>
      <BrowserRouter>
        <AuthProvider>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route
                path="/login"
                element={
                  <RedirectIfAuthed>
                    <LoginPage />
                  </RedirectIfAuthed>
                }
              />
              <Route element={<RequireAuth />}>
                {/* Printable, without the sidebar. */}
                <Route path="c/:companyId/payroll/:month/payslips/:employeeId" element={<PayslipPage />} />
                <Route element={<AppShell />}>
                  <Route index element={<OverviewPage />} />
                  <Route path="account" element={<AccountPage />} />
                  <Route path="c/:companyId" element={<CompanyRoute />}>
                    <Route path="employees" element={<EmployeesPage />} />
                    <Route path="candidates" element={<EmployeesPage candidates key="candidates" />} />
                    <Route path="employees/:employeeId" element={<EmployeeProfilePage />} />
                    <Route path="assets" element={<AssetsPage />} />
                    <Route path="assets/:assetId" element={<AssetDetailPage />} />
                    <Route path="exits" element={<ExitsPage />} />
                    <Route path="attendance" element={<AttendancePage />} />
                    <Route path="payroll" element={<PayrollPage />} />
                    {FEATURES.offerLetters && (
                      <>
                        <Route path="offer-letters" element={<OfferLettersPage />} />
                        <Route path="offer-letters/templates/:templateId" element={<TemplateEditorPage />} />
                        <Route path="offer-letters/:letterId" element={<LetterPage />} />
                      </>
                    )}
                    <Route path="settings" element={<CompanySetupPage />} />
                  </Route>
                  <Route path="admin" element={<RequireRole role="super_admin" />}>
                    <Route path="companies" element={<CompaniesPage />} />
                    <Route path="hr-accounts" element={<HrAccountsPage />} />
                  </Route>
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Route>
            </Routes>
          </Suspense>
        </AuthProvider>
      </BrowserRouter>
      </ConfirmProvider>
      <Toaster position="bottom-right" toastOptions={{ className: "font-sans" }} />
    </QueryClientProvider>
  );
}
