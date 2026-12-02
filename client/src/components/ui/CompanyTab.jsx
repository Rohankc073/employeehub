import { cn } from "@/lib/cn";

/** Small coloured square with the company's initials. */
export function CompanyAvatar({ company, size = "md", className }) {
  if (!company) return null;
  const initials = (company.code || company.name || "?").slice(0, 2).toUpperCase();
  const sizes = { sm: "size-6 text-[0.625rem] rounded-md", md: "size-8 text-xs rounded-lg", lg: "size-11 text-sm rounded-xl" };
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center font-semibold text-white", sizes[size], className)}
      style={{ backgroundColor: company.color }}
      aria-hidden
    >
      {initials}
    </span>
  );
}

/** Pill showing a company's code with its colour dot. */
export function CompanyTab({ company, className }) {
  if (!company) return null;
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-full border border-line bg-surface pr-2.5 pl-2 text-xs font-medium text-ink", className)}>
      <span className="size-2 rounded-full" style={{ backgroundColor: company.color }} aria-hidden />
      {company.code}
    </span>
  );
}
