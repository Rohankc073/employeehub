import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { companyPath } from "@/lib/activeCompany";
import { days, money, monthLabel } from "@/lib/attendance";
import { formatDate } from "@/lib/format";
import { amountInWords } from "@/lib/numberWords";
import { downloadPdf, printPdf } from "@/lib/pagePdf";
import { Button } from "@/components/ui/Button";
import { ErrorState, PageLoader } from "@/components/ui/States";

const initials = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");

function Detail({ label, value }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-3 py-1.5 text-[13px]">
      <dt className="text-muted">{label}</dt>
      <dd className="font-semibold text-ink">{value || "—"}</dd>
    </div>
  );
}

/** A printable payslip in the usual format: earnings and deductions side by side, net pay in words. */
export default function PayslipPage() {
  const { companyId, month, employeeId } = useParams();
  const sheet = useRef(null);
  const [busy, setBusy] = useState(null); // "print" | "download"
  const query = useQuery({
    queryKey: ["payslip", companyId, month, employeeId],
    queryFn: () => api.get(`/companies/${companyId}/payroll/${month}/payslips/${employeeId}`),
  });
  const back = `${companyPath(companyId, "payroll")}?month=${month}`;

  if (query.isPending) return <PageLoader label="Loading payslip" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={query.refetch} />;

  const { company, employee, item: i, adjustments, status } = query.data.data;
  const c = i.currency;
  const address = [company.address_line1, company.address_line2, company.city, company.state, company.country].filter(Boolean).join(", ");
  const paidDays = Math.max(0, i.employed_days - i.unpaid_days);
  const additions = adjustments.filter((a) => a.kind === "addition");
  const deductions = adjustments.filter((a) => a.kind === "deduction");
  const gross = i.earned_salary + i.additions;
  const fileName = `Payslip ${i.full_name}${i.employee_code ? ` (${i.employee_code})` : ""} ${monthLabel(month)}.pdf`;
  const run = async (kind) => {
    // Open the print tab straight away (inside the click) so pop-up blockers allow it.
    const win = kind === "print" ? window.open("", "_blank") : null;
    setBusy(kind);
    try {
      if (kind === "print") await printPdf(sheet.current, win);
      else await downloadPdf(sheet.current, fileName);
    } catch {
      win?.close();
      toast.error("Couldn't make the PDF. Try again, or use your browser's print.");
    } finally {
      setBusy(null);
    }
  };
  const brand = /^#[0-9a-f]{6}$/i.test(company.color || "") ? company.color : "#1d4ed8";

  const earningRows = [
    {
      label: "Salary",
      note: i.earned_salary !== i.monthly_salary ? `Monthly ${money(i.monthly_salary)}${i.unpaid_days ? ` · ${days(i.unpaid_days)} LOP` : ""}${i.employed_days < i.days_in_month ? ` · ${i.employed_days} of ${i.days_in_month} days` : ""}` : null,
      amount: i.earned_salary,
    },
    ...additions.map((a) => ({ label: a.label, amount: a.amount })),
  ];
  const deductionRows = deductions.map((a) => ({ label: a.label, amount: a.amount }));
  const rows = Math.max(earningRows.length, deductionRows.length, 2);

  return (
    <div className="min-h-dvh bg-paper px-4 py-6 sm:py-10 print:bg-white print:p-0">
      {/* Browsers drop colours when printing unless told otherwise: keep every colour exactly. */}
      <style>{"@page { size: A4; margin: 10mm; } @media print { html, body { background: #fff !important; } *, *::before, *::after { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color-adjust: exact !important; } }"}</style>

      <div className="mx-auto mb-4 flex max-w-[52rem] items-center justify-between gap-3 print:hidden">
        <Link to={back} className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
          <ArrowLeft className="size-4" aria-hidden />
          Back to payroll
        </Link>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => run("download")} loading={busy === "download"} disabled={Boolean(busy)}>
            {busy !== "download" && <Download className="size-4" aria-hidden />}
            Download PDF
          </Button>
          <Button onClick={() => run("print")} loading={busy === "print"} disabled={Boolean(busy)}>
            {busy !== "print" && <Printer className="size-4" aria-hidden />}
            Print
          </Button>
        </div>
      </div>

      <article ref={sheet} className="mx-auto max-w-[52rem] overflow-hidden rounded-2xl border border-line bg-surface shadow-card print:max-w-none print:rounded-none print:border-0 print:shadow-none">
        {status === "draft" && (
          <div className="bg-warn-soft px-8 py-2 text-center text-[11px] font-semibold tracking-wider text-warn uppercase">Draft · payroll for this month isn't finalised</div>
        )}

        {/* Company header */}
        <div className="h-2" style={{ background: brand }} />
        <header
          className="flex flex-col gap-5 px-8 pt-7 pb-6 sm:flex-row sm:items-start sm:justify-between print:flex-row print:items-start print:justify-between"
          style={{ background: `linear-gradient(120deg, ${brand}1f 0%, ${brand}0a 55%, #ffffff 100%)` }}
        >
          <div className="flex items-start gap-4">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-xl text-[15px] font-bold text-white shadow-sm" style={{ background: brand }}>
              {initials(company.name)}
            </span>
            <div className="min-w-0">
              <h1 className="text-lg leading-tight font-bold">{company.name}</h1>
              {address && <p className="mt-1 max-w-sm text-[12.5px] leading-relaxed text-muted">{address}</p>}
              {(company.contact_email || company.contact_phone) && <p className="text-[12.5px] text-muted">{[company.contact_email, company.contact_phone].filter(Boolean).join(" · ")}</p>}
            </div>
          </div>
          <div className="sm:text-right print:text-right">
            <p className="text-[11px] font-semibold tracking-[0.14em] text-muted uppercase">Payslip for the month of</p>
            <p className="mt-0.5 text-xl font-bold tracking-tight" style={{ color: brand }}>
              {monthLabel(month)}
            </p>
          </div>
        </header>
        <div className="h-px bg-line" />

        {/* Employee summary + net pay */}
        <section className="grid gap-6 px-8 py-6 md:grid-cols-[1fr_17rem] print:grid-cols-[1fr_15rem]">
          <div>
            <h2 className="mb-2 text-[11px] font-semibold tracking-[0.14em] text-faint uppercase">Employee summary</h2>
            <dl>
              <Detail label="Employee name" value={i.full_name} />
              <Detail label="Employee ID" value={i.employee_code} />
              <Detail label="Designation" value={i.designation} />
              <Detail label="Department" value={i.department} />
              <Detail label="Date of joining" value={employee.joining_date ? formatDate(employee.joining_date) : null} />
              <Detail label="Pay period" value={monthLabel(month)} />
            </dl>
          </div>
          <div className="flex flex-col overflow-hidden rounded-xl border border-ok/25 bg-ok-soft/60">
            <div className="flex-1 px-5 py-4">
              <p className="text-[12px] font-medium text-muted">Employee net pay</p>
              <p className="mt-1 text-[26px] leading-tight font-bold tracking-tight text-ink tabular-nums">{money(i.net_pay, c)}</p>
            </div>
            <dl className="grid grid-cols-2 divide-x divide-ok/20 border-t border-dashed border-ok/30 text-center">
              <div className="px-3 py-2.5">
                <dt className="text-[11.5px] text-muted">Paid days</dt>
                <dd className="text-[15px] font-bold tabular-nums">{days(paidDays)}</dd>
              </div>
              <div className="px-3 py-2.5">
                <dt className="text-[11.5px] text-muted">LOP days</dt>
                <dd className={cn("text-[15px] font-bold tabular-nums", i.unpaid_days && "text-danger")}>{days(i.unpaid_days)}</dd>
              </div>
            </dl>
          </div>
        </section>

        {/* Earnings | Deductions */}
        <section className="px-8">
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full table-fixed border-collapse text-[13px]">
              <thead>
                <tr className="text-left text-[11px] font-semibold tracking-wider text-white uppercase" style={{ background: brand }}>
                  <th className="w-[32%] px-4 py-2.5">Earnings</th>
                  <th className="w-[18%] px-4 py-2.5 text-right">Amount</th>
                  <th className="w-[32%] border-l border-white/25 px-4 py-2.5">Deductions</th>
                  <th className="w-[18%] px-4 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: rows }, (_, r) => {
                  const e = earningRows[r];
                  const d = deductionRows[r];
                  return (
                    <tr key={r} className="border-t border-line align-top">
                      <td className="px-4 py-2.5">
                        {e && (
                          <>
                            <span className="text-ink">{e.label}</span>
                            {e.note && <span className="block text-[11.5px] text-faint">{e.note}</span>}
                          </>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{e ? money(e.amount) : ""}</td>
                      <td className="border-l border-line px-4 py-2.5 text-ink">{d ? d.label : r === 0 && !deductionRows.length ? <span className="text-faint">No deductions</span> : ""}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{d ? money(d.amount) : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-line bg-paper font-bold">
                  <td className="px-4 py-3">Gross earnings</td>
                  <td className="px-4 py-3 text-right tabular-nums">{money(gross)}</td>
                  <td className="border-l border-line px-4 py-3">Total deductions</td>
                  <td className="px-4 py-3 text-right tabular-nums">{money(i.deductions)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* Net payable */}
        <section className="px-8 pt-5">
          <div className="flex flex-col gap-1 rounded-xl border px-5 py-4 sm:flex-row sm:items-center sm:justify-between print:flex-row print:items-center print:justify-between" style={{ background: `${brand}14`, borderColor: `${brand}40` }}>
            <div>
              <p className="text-[14px] font-bold text-ink">Total net payable</p>
              <p className="text-[12px] text-muted">Gross earnings − Total deductions</p>
            </div>
            <p className="text-[22px] font-bold tracking-tight tabular-nums" style={{ color: brand }}>
              {money(i.net_pay, c)}
            </p>
          </div>
          <p className="mt-3 text-center text-[13px] text-muted">
            Amount in words: <span className="font-semibold text-ink">{amountInWords(i.net_pay, c)}</span>
          </p>
        </section>

        {/* Attendance */}
        <section className="px-8 pt-6">
          <h2 className="mb-2 text-[11px] font-semibold tracking-[0.14em] text-faint uppercase">Attendance</h2>
          <dl className="grid grid-cols-3 overflow-hidden rounded-xl border border-line text-center sm:grid-cols-6 print:grid-cols-6">
            {[
              ["Days in month", i.days_in_month],
              ["Present", days(i.present_days)],
              ["Paid / sick leave", days(i.paid_leave_days + i.sick_leave_days)],
              ["Absent", days(i.absent_days)],
              ["Unpaid leave", days(i.unpaid_leave_days)],
              ["Half days", days(i.half_days)],
            ].map(([k, v], n) => (
              <div key={k} className={cn("px-2 py-2.5", n % 3 !== 0 && "border-l border-line", n >= 3 && "border-t border-line sm:border-t-0", n === 3 && "sm:border-l")}>
                <dt className="text-[11px] text-muted">{k}</dt>
                <dd className="text-[15px] font-bold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </section>

        <footer className="mt-8 border-t border-line px-8 py-4 text-center text-[11.5px] text-faint">
          This is a system-generated payslip and does not need a signature. One day's pay is the monthly salary ÷ 30 ({money(i.day_rate, c)}).
        </footer>
      </article>
    </div>
  );
}
