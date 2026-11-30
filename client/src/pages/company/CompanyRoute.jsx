import { useEffect } from "react";
import { Outlet, useParams } from "react-router-dom";
import { useAuth } from "@/auth/AuthProvider";
import { useActiveCompany } from "@/lib/activeCompany";
import NotFoundPage from "@/pages/NotFoundPage";

/** Guards /c/:companyId/* and remembers it as the active company. */
export default function CompanyRoute() {
  const { companyId } = useParams();
  const { companies } = useAuth();
  const { setCompanyId } = useActiveCompany();
  const company = companies.find((c) => c.id === Number(companyId));

  useEffect(() => {
    if (company) setCompanyId(company.id);
  }, [company, setCompanyId]);

  if (!company) return <NotFoundPage />;
  return <Outlet context={{ company }} />;
}
