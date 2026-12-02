// A month's payroll as a printable A4 (landscape) PDF report:
//   a header with the company and the month, a summary of the money per currency,
//   one row per person (headings repeat on every page), the totals, and lines to sign it off.
// Built as HTML and printed by the same locked-down headless Chrome as the offer letters.
const nepali = require("../../lib/nepaliCalendar");
const { htmlToPdf } = require("../offers/pdf");

const esc = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** "AED 12,000.00"; Indian and Nepali rupees grouped in lakhs: "NPR 1,20,000.00". */
function money(value, currency) {
  const n = Number(value) || 0;
  const locale = ["INR", "NPR"].includes(currency) ? "en-IN" : "en-US";
  const text = Math.abs(n).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n < 0 ? "-" : ""}${currency ? `${currency} ` : ""}${text}`;
}
const days = (n) => (Number(n) || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const brand = (color) => (/^#[0-9a-f]{6}$/i.test(color || "") ? color : "#0b1f3a");
const initials = (name) =>
  String(name || "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("") || "•";

/** "1 Feb 2026", or "1 Kartik 2083" for a Nepal office. */
const dateLabel = (m, date) =>
  m.calendar === "bs" ? nepali.formatBs(date) : new Date(`${date}T00:00:00Z`).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const stampLabel = (d) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const addressOf = (c) => [c.address_line1, c.address_line2, c.city, c.state, c.country].filter(Boolean).join(", ");

const css = (accent) => `
  @page { size: A4 landscape; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: "Inter", "Segoe UI", "Helvetica Neue", Arial, "Liberation Sans", "DejaVu Sans", sans-serif;
         font-size: 8.4pt; line-height: 1.35; color: #1b2230; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .muted { color: #6b7385; }

  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px;
          padding-bottom: 12px; border-bottom: 2.5px solid ${accent}; }
  .org { display: flex; gap: 12px; align-items: center; min-width: 0; }
  .mark { flex: none; width: 46px; height: 46px; border-radius: 9px; background: ${accent}; color: #fff;
          display: flex; align-items: center; justify-content: center; font-size: 15pt; font-weight: 700; letter-spacing: .5px; }
  .org h1 { margin: 0; font-size: 17pt; line-height: 1.15; color: #0b1f3a; letter-spacing: -.2px; }
  .org p { margin: 3px 0 0; font-size: 8.2pt; color: #6b7385; }
  .title { text-align: right; flex: none; }
  .title .kicker { font-size: 7.6pt; font-weight: 700; letter-spacing: 2.4px; text-transform: uppercase; color: ${accent}; }
  .title h2 { margin: 2px 0 4px; font-size: 18pt; line-height: 1.1; color: #0b1f3a; }
  .title .period { font-size: 8.2pt; color: #6b7385; }
  .pill { display: inline-block; margin-top: 6px; padding: 3px 10px; border-radius: 999px; font-size: 7.6pt; font-weight: 700; }
  .pill.done { background: #e5f5ec; color: #12804a; }
  .pill.draft { background: #fff4e0; color: #a86200; }

  .summary { display: grid; grid-template-columns: 0.7fr 1fr 1fr 1fr 1fr 1.15fr; gap: 8px; margin: 12px 0 12px; }
  .card { border: 1px solid #e3e7ee; border-radius: 8px; padding: 8px 11px; background: #fbfcfe; break-inside: avoid; }
  .card .label { font-size: 7.2pt; font-weight: 600; text-transform: uppercase; letter-spacing: .6px; color: #6b7385; }
  .card .value { margin-top: 4px; font-size: 10.2pt; font-weight: 700; color: #0b1f3a; font-variant-numeric: tabular-nums; }
  .card .value + .value { margin-top: 1px; }
  .card .value.red { color: #c8323f; }
  .card.net { background: ${accent}; border-color: ${accent}; }
  .card.net .label { color: rgba(255,255,255,.78); }
  .card.net .value { color: #fff; }

  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  thead th { background: #0b1f3a; color: #fff; font-size: 7.3pt; font-weight: 700; text-transform: uppercase;
             letter-spacing: .5px; padding: 7px 7px; text-align: left; vertical-align: bottom; }
  thead th.num { text-align: right; }
  thead th:first-child { border-top-left-radius: 6px; }
  thead th:last-child { border-top-right-radius: 6px; }
  tbody td { padding: 3.5px 7px; border-bottom: 1px solid #e8ebf1; vertical-align: middle; }
  tbody tr { break-inside: avoid; }
  tbody tr.person:nth-child(even) td { background: #f7f9fc; }
  .who { line-height: 1.22; }
  .who b { display: block; font-size: 8.6pt; color: #0b1f3a; }
  .who span { display: block; font-size: 7.4pt; color: #6b7385; }
  .idx { color: #9aa1b0; width: 22px; }
  td.net { font-weight: 700; color: #0b1f3a; }
  .dash { color: #b3b9c5; }
  .warn { display: block; font-size: 7pt; color: #a86200; }
  tr.total td { background: #eef2f8 !important; font-weight: 700; color: #0b1f3a; border-bottom: 0; border-top: 1.5px solid #0b1f3a; }
  tr.total + tr.total td { border-top: 1px solid #d5dbe6; }
  tr.total td.net { color: ${accent}; }

  /* Sign-off lines, set well below the table so there's room to sign above each line. The
     room is padding, not margin, so it moves with the lines if they go onto a new page. */
  .sign { display: grid; grid-template-columns: repeat(3, 1fr); gap: 40px; padding-top: 14mm; break-inside: avoid; }
  .sign div { border-top: 1px solid #8b93a3; padding-top: 6px; font-size: 7.8pt; color: #6b7385; }
  .sign b { display: block; color: #1b2230; font-size: 8.2pt; margin-bottom: 1px; }
  .empty { padding: 30px; text-align: center; color: #6b7385; border: 1px dashed #cfd6e1; border-radius: 8px; }
`;

/** The report as an HTML document (exported for tests). */
function pdfPayrollHtml({ company, m, p }) {
  const accent = brand(company.color);
  const draft = p.status !== "finalized";
  const totals = p.totals?.by_currency ?? [];
  const items = p.items ?? [];
  const lines = (pick, cls = "") =>
    totals.length ? totals.map((t) => `<div class="value ${cls}">${esc(money(pick(t), t.currency))}</div>`).join("") : `<div class="value">–</div>`;
  const orDash = (n, c) => (Number(n) ? esc(money(n, c)) : `<span class="dash">–</span>`);
  const period = m.start && m.end ? `${dateLabel(m, m.start)} – ${dateLabel(m, m.end)}` : "";
  const status = draft
    ? `<span class="pill draft">Draft · not finalised yet</span>`
    : `<span class="pill done">Finalised${p.finalized_at ? ` ${esc(stampLabel(p.finalized_at))}` : ""}${p.finalized_by_name ? ` by ${esc(p.finalized_by_name)}` : ""}</span>`;
  const contact = [addressOf(company), company.contact_phone, company.contact_email].filter(Boolean).join("  ·  ");

  const rows = items
    .map((i, n) => {
      const leave = (Number(i.paid_leave_days) || 0) + (Number(i.sick_leave_days) || 0);
      const sub = [i.employee_code, i.designation].filter(Boolean).join(" · ");
      return `<tr class="person">
        <td class="idx">${n + 1}</td>
        <td class="who"><b>${esc(i.full_name)}</b>${sub ? `<span>${esc(sub)}</span>` : ""}</td>
        <td>${esc(i.department) || `<span class="dash">–</span>`}</td>
        <td class="num">${esc(money(i.monthly_salary, i.currency))}</td>
        <td class="num">${days(i.days_so_far)}</td>
        <td class="num">${days(i.present_days)}${Number(i.unmarked_days) ? `<span class="warn">${days(i.unmarked_days)} not marked</span>` : ""}</td>
        <td class="num">${leave ? days(leave) : `<span class="dash">–</span>`}</td>
        <td class="num">${Number(i.unpaid_days) ? days(i.unpaid_days) : `<span class="dash">–</span>`}</td>
        <td class="num">${esc(money(i.earned_salary, i.currency))}</td>
        <td class="num">${orDash(i.additions, i.currency)}</td>
        <td class="num">${orDash(i.deductions, i.currency)}</td>
        <td class="num net">${esc(money(i.net_pay, i.currency))}</td>
      </tr>`;
    })
    .join("");

  const totalRows = totals
    .map(
      (t) => `<tr class="total">
        <td></td>
        <td>Total${totals.length > 1 ? ` (${esc(t.currency)})` : ""}</td>
        <td class="muted">${t.employees} ${t.employees === 1 ? "person" : "people"}</td>
        <td class="num">${esc(money(t.salaries, t.currency))}</td>
        <td></td><td></td><td></td><td></td>
        <td class="num">${esc(money(t.earned, t.currency))}</td>
        <td class="num">${esc(money(t.additions, t.currency))}</td>
        <td class="num">${esc(money(t.deductions, t.currency))}</td>
        <td class="num net">${esc(money(t.net, t.currency))}</td>
      </tr>`
    )
    .join("");

  const table = items.length
    ? `<table>
        <thead><tr>
          <th>#</th><th>Employee</th><th>Department</th><th class="num">Monthly salary</th>
          <th class="num">Days</th><th class="num">Present</th><th class="num">Paid leave</th><th class="num">Unpaid days</th>
          <th class="num">Salary earned</th><th class="num">Extra pay</th><th class="num">Deductions</th><th class="num">Net pay</th>
        </tr></thead>
        <tbody>${rows}${totalRows}</tbody>
      </table>`
    : `<div class="empty">No one is on the payroll for ${esc(m.label)}.</div>`;

  return `<!doctype html><html><head><meta charset="utf-8"><title>Payroll ${esc(company.name)} ${esc(m.label)}</title><style>${css(accent)}</style></head><body>
    <header class="head">
      <div class="org">
        <div class="mark">${esc(initials(company.name))}</div>
        <div><h1>${esc(company.name)}</h1>${contact ? `<p>${esc(contact)}</p>` : ""}</div>
      </div>
      <div class="title">
        <div class="kicker">Payroll</div>
        <h2>${esc(m.label)}</h2>
        ${period ? `<div class="period">${esc(period)}</div>` : ""}
        ${status}
      </div>
    </header>

    <section class="summary">
      <div class="card"><div class="label">People</div><div class="value">${items.length}</div></div>
      <div class="card"><div class="label">Monthly salaries</div>${lines((t) => t.salaries)}</div>
      <div class="card"><div class="label">Taken off for unpaid days</div>${lines((t) => t.absence_deductions ?? 0, "red")}</div>
      <div class="card"><div class="label">Extra pay</div>${lines((t) => t.additions)}</div>
      <div class="card"><div class="label">Deductions</div>${lines((t) => t.deductions)}</div>
      <div class="card net"><div class="label">Net pay</div>${lines((t) => t.net)}</div>
    </section>

    ${table}

    <section class="sign">
      <div><b>Prepared by</b>Name, signature and date</div>
      <div><b>Checked by</b>Name, signature and date</div>
      <div><b>Approved by</b>Name, signature and date</div>
    </section>
  </body></html>`;
}

/** The report as a PDF Buffer. */
async function renderPayrollPdf({ company, m, p }) {
  const footer = `<div style="width:100%;padding:0 10mm;font-family:Arial,sans-serif;font-size:7pt;color:#8b93a3;display:flex;justify-content:space-between">
      <span>${esc(company.name)} · Payroll ${esc(m.label)}${p.status !== "finalized" ? " · Draft" : ""}</span>
      <span>Generated ${esc(stampLabel(Date.now()))} · Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
    </div>`;
  return htmlToPdf(pdfPayrollHtml({ company, m, p }), {
    format: "A4",
    landscape: true,
    displayHeaderFooter: true,
    headerTemplate: "<div></div>",
    footerTemplate: footer,
    margin: { top: "10mm", bottom: "13mm", left: "10mm", right: "10mm" },
  });
}

/** Same name as the Excel file, as .pdf. */
const pdfName = (xlsxName) => xlsxName.replace(/\.xlsx$/, ".pdf");

module.exports = { pdfPayrollHtml, renderPayrollPdf, pdfName };
