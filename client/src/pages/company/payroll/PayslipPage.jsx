import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { companyPath } from "@/lib/activeCompany";
import { adDate, amount, days, money } from "@/lib/attendance";
import { formatBs } from "@/lib/nepaliCalendar";
import { formatDate } from "@/lib/format";
import { countryName } from "@/lib/countries";
import { amountInWords } from "@/lib/numberWords";
import { downloadPdf, printPdf } from "@/lib/pagePdf";
import { Button } from "@/components/ui/Button";
import { ErrorState, PageLoader } from "@/components/ui/States";

// The slip is laid out as one A4 page (794 × 1123 CSS px), so the PDF matches the screen exactly.
const PAGE_W = 794;
const PAGE_H = 1123;
const round2 = (n) => Math.round(n * 100) / 100;

const initials = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");

/** Join address parts, dropping repeats ("Dubai, Dubai") and parts already inside another part. */
function addressOf(company) {
  const parts = [company.address_line1, company.address_line2, company.city, company.state, company.country].map((p) => (p || "").trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    const lower = p.toLowerCase();
    if (out.some((o) => o.toLowerCase() === lower)) continue;
    if (parts.some((o) => o.length > p.length && o.toLowerCase().includes(lower))) continue;
    out.push(p);
  }
  return out.join(", ");
}


function SectionTitle({ children, brand }) {
  return (
    <h2 className="mb-2 flex items-center gap-2 text-[10.5px] font-bold tracking-[0.16em] uppercase" style={{ color: brand }}>
      {children}
    </h2>
  );
}

/** A printable payslip laid out like a paper slip: letterhead, details grid, earnings and deductions, net pay, signatures. */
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

  const { company, employee, item: i, adjustments, status, finalized_at, calendar, label: monthName, start, end, rate_days: rateDays, pay_date: payDate } = query.data.data;
  const bs = calendar === "bs"; // Nepal office: Nepali month, paid on the 1st of the next one
  const c = i.currency;
  const brand = /^#[0-9a-f]{6}$/i.test(company.color || "") ? company.color : "#1d4ed8";
  const address = addressOf(company);
  const contact = [company.contact_phone, company.contact_email].filter(Boolean).join("  ·  ");

  // Salary for the days employed this month (the full salary unless they joined or left mid-month),
  // shown in earnings; loss of pay for unpaid days is shown as a deduction.
  // A month still running only counts the days so far.
  const soFar = i.days_so_far ?? i.employed_days;
  const toCome = i.upcoming_days ?? 0;
  const fullMonth = soFar >= i.days_in_month;
  const basic = round2(fullMonth ? i.monthly_salary : Math.min(i.monthly_salary, (i.monthly_salary / rateDays) * soFar));
  const lop = round2(Math.max(0, basic - i.earned_salary));
  const additions = adjustments.filter((a) => a.kind === "addition");
  const deductions = adjustments.filter((a) => a.kind === "deduction");
  const gross = round2(basic + i.additions);
  const totalDeductions = round2(lop + i.deductions);
  const paidDays = Math.max(0, soFar - i.unpaid_days);
  const offDays = Math.max(
    0,
    soFar - i.present_days - i.paid_leave_days - i.sick_leave_days - i.absent_days - i.unpaid_leave_days - i.half_days - i.unmarked_days
  );

  const earningRows = [
    { label: "Basic salary", note: fullMonth ? null : toCome ? `For ${soFar} of ${i.days_in_month} days so far` : `For ${i.employed_days} of ${i.days_in_month} days`, amount: basic },
    ...additions.map((a) => ({ label: a.label, amount: Number(a.amount) })),
  ];
  const deductionRows = [
    ...(lop > 0 ? [{ label: "Loss of pay", note: `${days(i.unpaid_days)} ${i.unpaid_days === 1 ? "day" : "days"} × ${amount(i.day_rate, c)}`, amount: lop }] : []),
    ...deductions.map((a) => ({ label: a.label, amount: Number(a.amount) })),
  ];
  const rows = Math.max(earningRows.length, deductionRows.length, 3);

  const details = [
    ["Employee name", i.full_name, "Employee ID", i.employee_code],
    ["Designation", i.designation, "Department", i.department],
    ["Date of joining", employee.joining_date ? formatDate(employee.joining_date) : null, "Work location", employee.work_location],
    ["Nationality", countryName(employee.nationality) ?? employee.nationality, "Pay period", bs ? `${formatBs(start)} – ${formatBs(end)}` : `${formatDate(start)} – ${formatDate(end)}`],
    ...(bs ? [["Pay date", payDate ? `${formatBs(payDate)} (${adDate(payDate, "short")})` : null, "In English dates", `${adDate(start, "short")} – ${adDate(end, "short")}`]] : []),
    ["Paid days", days(paidDays), "Loss of pay days", days(i.unpaid_days)],
  ];
  const attendance = [
    ["Days in month", i.days_in_month],
    ["Present", days(i.present_days)],
    ["Weekly off & holidays", days(offDays)],
    ["Paid / sick leave", days(i.paid_leave_days + i.sick_leave_days)],
    ["Absent", days(i.absent_days)],
    ["Unpaid leave", days(i.unpaid_leave_days)],
    ["Half days", days(i.half_days)],
    ...(i.unmarked_days ? [["Not marked", days(i.unmarked_days)]] : []),
    ...(toCome ? [["Still to come", days(toCome)]] : []),
  ];

  const fileName = `Payslip ${i.full_name}${i.employee_code ? ` (${i.employee_code})` : ""} ${monthName}.pdf`;
  const run = async (kind) => {
    // Open the print tab straight away (inside the click) so pop-up blockers allow it.
    const win = kind === "print" ? window.open("", "_blank") : null;
    setBusy(kind);
    try {
      if (kind === "print") await printPdf(sheet.current, win, { margin: 0 });
      else await downloadPdf(sheet.current, fileName, { margin: 0 });
    } catch {
      win?.close();
      toast.error("Couldn't make the PDF. Try again, or use your browser's print.");
    } finally {
      setBusy(null);
    }
  };

  const cell = "border border-[#d9dee5] px-3 py-[7px]";
  const label = `${cell} bg-[#f6f7f9] text-[11.5px] font-medium text-[#5b6472]`;

  return (
    <div className="min-h-dvh bg-paper py-6 sm:py-10 print:bg-white print:p-0">
      {/* Browsers drop colours when printing unless told otherwise: keep every colour exactly. */}
      <style>{"@page { size: A4; margin: 0; } @media print { html, body { background: #fff !important; } *, *::before, *::after { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; } }"}</style>

      <div className="mx-auto mb-4 flex items-center justify-between gap-3 px-4 print:hidden" style={{ maxWidth: PAGE_W + 32 }}>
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

      {/* The page keeps its paper size; on a phone it scrolls sideways inside this box. */}
      <div className="relative overflow-x-auto px-4 pb-2 print:overflow-visible print:p-0">
        <article
          ref={sheet}
          className="paper-fixed relative mx-auto flex flex-col bg-white text-[#1b2230] shadow-[0_1px_3px_rgba(16,24,40,0.08),0_12px_32px_-12px_rgba(16,24,40,0.18)] print:shadow-none"
          style={{ width: PAGE_W, minHeight: PAGE_H }}
        >
          <div className="h-[6px]" style={{ background: brand }} />

          {/* Letterhead */}
          <header className="flex items-start justify-between gap-8 px-12 pt-9 pb-6">
            <div className="flex min-w-0 items-start gap-4">
              <span className="flex size-[52px] shrink-0 items-center justify-center rounded-lg text-[17px] font-bold text-white" style={{ background: brand }}>
                {initials(company.name)}
              </span>
              <div className="min-w-0 pt-0.5">
                <h1 className="text-[21px] leading-tight font-bold tracking-tight">{company.name}</h1>
                {address && <p className="mt-1 max-w-[368px] text-[11.5px] leading-relaxed text-[#5b6472]">{address}</p>}
                {contact && <p className="mt-0.5 text-[11.5px] text-[#5b6472]">{contact}</p>}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-[26px] leading-none font-bold tracking-[0.18em]" style={{ color: brand }}>
                PAYSLIP
              </p>
              <p className="mt-2 text-[13px] font-semibold">{monthName}</p>
              {bs && <p className="text-[11px] text-[#5b6472]">{adDate(start, "short")} – {adDate(end, "short")}</p>}
              {status === "draft" ? (
                <p className="mt-1.5 inline-block rounded border border-[#e7b04a] bg-[#fff7e6] px-2 py-0.5 text-[10px] font-bold tracking-[0.12em] text-[#a8650b] uppercase">{toCome ? "Draft · month still running" : "Draft · not final"}</p>
              ) : (
                finalized_at && <p className="mt-1 text-[11px] text-[#5b6472]">Issued {formatDate(finalized_at)}</p>
              )}
            </div>
          </header>
          <div className="mx-12 border-t-2" style={{ borderColor: brand }} />

          <div className="flex flex-1 flex-col px-12 pt-6 pb-8">
            {/* Employee details */}
            <SectionTitle brand={brand}>Employee details</SectionTitle>
            <table className="w-full table-fixed border-collapse text-[12.5px]">
              <colgroup>
                <col className="w-[19%]" />
                <col className="w-[31%]" />
                <col className="w-[19%]" />
                <col className="w-[31%]" />
              </colgroup>
              <tbody>
                {details.map(([l1, v1, l2, v2]) => (
                  <tr key={l1}>
                    <th scope="row" className={`${label} text-left`}>{l1}</th>
                    <td className={`${cell} font-semibold`}>{v1 || "—"}</td>
                    <th scope="row" className={`${label} text-left`}>{l2}</th>
                    <td className={`${cell} font-semibold`}>{v2 || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Earnings | Deductions */}
            <div className="mt-6">
              <SectionTitle brand={brand}>Salary details ({c})</SectionTitle>
              <table className="w-full table-fixed border-collapse text-[12.5px]">
                <colgroup>
                  <col className="w-[31%]" />
                  <col className="w-[19%]" />
                  <col className="w-[31%]" />
                  <col className="w-[19%]" />
                </colgroup>
                <thead>
                  <tr className="text-[10.5px] font-bold tracking-[0.1em] text-white uppercase" style={{ background: brand }}>
                    <th className="border px-3 py-2 text-left" style={{ borderColor: brand }}>Earnings</th>
                    <th className="border px-3 py-2 text-right" style={{ borderColor: brand }}>Amount</th>
                    <th className="border px-3 py-2 text-left" style={{ borderColor: brand }}>Deductions</th>
                    <th className="border px-3 py-2 text-right" style={{ borderColor: brand }}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: rows }, (_, r) => {
                    const e = earningRows[r];
                    const d = deductionRows[r];
                    return (
                      <tr key={r} className="align-top">
                        <td className={cell}>
                          {e ? (
                            <>
                              {e.label}
                              {e.note && <span className="block text-[10.5px] text-[#7a8391]">{e.note}</span>}
                            </>
                          ) : (
                            "\u00a0"
                          )}
                        </td>
                        <td className={`${cell} text-right tabular-nums`}>{e ? amount(e.amount, c) : ""}</td>
                        <td className={cell}>
                          {d ? (
                            <>
                              {d.label}
                              {d.note && <span className="block text-[10.5px] text-[#7a8391]">{d.note}</span>}
                            </>
                          ) : r === 0 ? (
                            <span className="text-[#9aa2ae]">No deductions</span>
                          ) : (
                            ""
                          )}
                        </td>
                        <td className={`${cell} text-right tabular-nums`}>{d ? amount(d.amount, c) : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-[#f6f7f9] font-bold">
                    <td className={cell}>Gross earnings</td>
                    <td className={`${cell} text-right tabular-nums`}>{amount(gross, c)}</td>
                    <td className={cell}>Total deductions</td>
                    <td className={`${cell} text-right tabular-nums`}>{amount(totalDeductions, c)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Net pay */}
            <div className="mt-5 flex items-stretch overflow-hidden rounded-md border" style={{ borderColor: brand }}>
              <div className="flex flex-1 flex-col justify-center px-5 py-3.5" style={{ background: `${brand}12` }}>
                <p className="text-[10.5px] font-bold tracking-[0.16em] uppercase" style={{ color: brand }}>
                  Net pay for {monthName}
                </p>
                <p className="mt-1 text-[12px] text-[#3b4452]">
                  <span className="text-[#5b6472]">In words: </span>
                  <span className="font-semibold">{amountInWords(i.net_pay, c)}</span>
                </p>
                <p className="mt-0.5 text-[10.5px] text-[#7a8391]">Gross earnings {amount(gross, c)} − Total deductions {amount(totalDeductions, c)}</p>
              </div>
              <div className="flex min-w-[208px] flex-col items-end justify-center px-5 py-3.5 text-white" style={{ background: brand }}>
                <p className="text-[10.5px] font-semibold tracking-[0.14em] uppercase opacity-80">Net payable</p>
                <p className="text-[24px] leading-tight font-bold tracking-tight tabular-nums">{money(i.net_pay, c)}</p>
              </div>
            </div>

            {/* Attendance */}
            <div className="mt-6">
              <SectionTitle brand={brand}>Attendance summary</SectionTitle>
              <table className="w-full table-fixed border-collapse text-center text-[12.5px]">
                <thead>
                  <tr>
                    {attendance.map(([k]) => (
                      <th key={k} className={`${label} px-1.5 text-center leading-tight`}>
                        {k}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    {attendance.map(([k, v]) => (
                      <td key={k} className={`${cell} text-[14px] font-bold tabular-nums`}>
                        {v}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Signatures */}
            <div className="mt-16 grid grid-cols-2 gap-16">
              {["Authorised signatory", "Employee signature"].map((s) => (
                <div key={s}>
                  <div className="h-10" />
                  <div className="border-t border-[#9aa2ae] pt-1.5 text-[11px] font-medium text-[#5b6472]">{s}</div>
                </div>
              ))}
            </div>
          </div>

          <footer className="border-t border-[#e3e7ec] px-12 py-3.5 text-center text-[10.5px] leading-relaxed text-[#7a8391]">
            This is a computer-generated payslip. One day's pay is the monthly salary ÷ {rateDays}{bs ? `, the days in ${monthName}` : ""} ({money(i.day_rate, c)}). For questions about this payslip, contact HR
            {company.contact_email ? ` at ${company.contact_email}` : ""}.
          </footer>
          <div className="h-[6px]" style={{ background: brand }} />
        </article>
      </div>
    </div>
  );
}
