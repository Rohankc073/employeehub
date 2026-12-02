// A month's payroll as a tidy Excel sheet:
//   row 1  the company's name, row 2 "Payroll for <month>", row 3 blank,
//   row 4  the column headings, then one row per person and a TOTAL row per currency.
// Every amount shows its currency in front (AED 12,000.00 / NPR 1,20,000.00). Only the
// Monthly salary heading has a filter button, and the headings stay in view while scrolling.
const ExcelJS = require("exceljs");
const JSZip = require("jszip");

const COLUMNS = [
  { header: "Employee code", key: "employee_code", width: 14 },
  { header: "Name", key: "full_name", width: 24 },
  { header: "Designation", key: "designation", width: 22 },
  { header: "Department", key: "department", width: 18 },
  { header: "Monthly salary", key: "monthly_salary", width: 19, money: true, filter: true },
  { header: "Days employed", key: "days_so_far", width: 10, days: true }, // so far, in a month still running
  { header: "Present", key: "present_days", width: 9, days: true },
  { header: "Paid leave", key: "paid_leave_days", width: 9, days: true },
  { header: "Sick leave", key: "sick_leave_days", width: 9, days: true },
  { header: "Absent", key: "absent_days", width: 9, days: true },
  { header: "Unpaid leave", key: "unpaid_leave_days", width: 9, days: true },
  { header: "Half days", key: "half_days", width: 9, days: true },
  { header: "Not marked", key: "unmarked_days", width: 9, days: true },
  { header: "Unpaid days", key: "unpaid_days", width: 9, days: true },
  { header: "Day rate", key: "day_rate", width: 16, money: true },
  { header: "Salary earned", key: "earned_salary", width: 19, money: true },
  { header: "Extra pay", key: "additions", width: 17, money: true },
  { header: "Deductions", key: "deductions", width: 17, money: true },
  { header: "Net pay", key: "net_pay", width: 19, money: true },
  // Kept for the TOTAL formulas (which add up one currency at a time) but hidden: the
  // currency is already shown in front of every amount.
  { header: "Currency", key: "currency", width: 10, center: true, hidden: true },
];
const TOTALLED = ["monthly_salary", "earned_salary", "additions", "deductions", "net_pay"];
const VISIBLE = COLUMNS.filter((c) => !c.hidden).length;

const TITLE_ROW = 1;
const SUBTITLE_ROW = 2;
const HEAD_ROW = 4;
const FIRST_ROW = HEAD_ROW + 1;

// "AED " in front of the number. Indian and Nepali rupees group in lakhs (1,20,000.00);
// the rest in thousands (120,000.00).
function moneyFormat(currency, value) {
  const code = /^[A-Z]{3}$/.test(currency || "") ? `"${currency} "` : "";
  if (["INR", "NPR"].includes(currency) && value >= 0) {
    return `[>=10000000]${code}##\\,##\\,##\\,##0.00;[>=100000]${code}##\\,##\\,##0.00;${code}##,##0.00`;
  }
  return `${code}#,##0.00;-${code}#,##0.00`;
}

const FONT = { name: "Calibri", size: 11 };
const NAVY = "FF0B1F3A";
const GRID = { style: "thin", color: { argb: "FFBFC5CE" } };
const BOX = { top: GRID, left: GRID, bottom: GRID, right: GRID };
const HEADER_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EDF5" } };
const TOTAL_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F5F9" } };
const colLetter = (n) => {
  let s = "";
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

/** The company's own colour as an Excel colour, or navy when it has none. */
const brandArgb = (color) => (/^#[0-9a-f]{6}$/i.test(color || "") ? `FF${color.slice(1).toUpperCase()}` : NAVY);

/**
 * File name HR can find again: Payroll_Himalaya_Traders_Kartik_2083.xlsx
 * (Payroll_Himalaya_Traders_Mangsir_2083.xlsx for Nepal offices; _DRAFT until finalised).
 */
function workbookName(company, m, draft) {
  const part = (s) => String(s || "").replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "");
  return `Payroll_${part(company.name) || "Company"}_${part(m.label)}${draft ? "_DRAFT" : ""}.xlsx`;
}

/** The Content-Disposition header for that name, with a plain-ASCII fallback for old browsers. */
function attachmentHeader(name) {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/**
 * Excel puts a filter button on every heading in the filter range. The range has to cover the
 * whole table (so sorting by salary moves whole rows), so hide every button except salary's.
 * ExcelJS can't write that, so it is added to the saved sheet XML.
 */
async function showOnlyFilterButtons(buffer, keep) {
  const zip = await JSZip.loadAsync(buffer);
  const path = "xl/worksheets/sheet1.xml";
  const xml = await zip.file(path).async("string");
  const hidden = COLUMNS.map((c, i) => (keep(c) ? "" : `<filterColumn colId="${i}" hiddenButton="1"/>`)).join("");
  const out = xml.replace(/<autoFilter ref="([^"]+)"\s*\/>/, `<autoFilter ref="$1">${hidden}</autoFilter>`);
  zip.file(path, out);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

/** Build the workbook. p is the month's payroll (items, totals and status). */
async function buildPayrollWorkbook({ company, m, p }) {
  const draft = p.status !== "finalized";
  const wb = new ExcelJS.Workbook();
  wb.creator = "EmployeeHub";
  wb.title = `Payroll ${company.name} ${m.label}`;
  const ws = wb.addWorksheet("Payroll", {
    views: [{ state: "frozen", ySplit: HEAD_ROW, showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: `${HEAD_ROW}:${HEAD_ROW}`,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    },
  });
  ws.columns = COLUMNS.map((c) => ({ key: c.key, width: c.width, hidden: !!c.hidden }));
  const align = (c) => ({ vertical: "middle", horizontal: c.money || c.days ? "right" : c.center ? "center" : "left" });
  const lastVisible = colLetter(VISIBLE);

  // Heading: the company's name, then which month this is.
  ws.mergeCells(`A${TITLE_ROW}:${lastVisible}${TITLE_ROW}`);
  const title = ws.getCell(`A${TITLE_ROW}`);
  title.value = company.name;
  title.font = { name: "Calibri", size: 18, bold: true, color: { argb: NAVY } };
  title.alignment = { vertical: "middle", horizontal: "left" };
  ws.getRow(TITLE_ROW).height = 32;

  ws.mergeCells(`A${SUBTITLE_ROW}:${lastVisible}${SUBTITLE_ROW}`);
  const subtitle = ws.getCell(`A${SUBTITLE_ROW}`);
  subtitle.value = `Payroll for ${m.label}${draft ? " (draft, not finalised yet)" : ""}`;
  subtitle.font = { name: "Calibri", size: 13, bold: true, color: { argb: draft ? "FFA86200" : "FF475569" } };
  subtitle.alignment = { vertical: "top", horizontal: "left" };
  subtitle.border = { bottom: { style: "medium", color: { argb: brandArgb(company.color) } } };
  ws.getRow(SUBTITLE_ROW).height = 22;
  ws.getRow(HEAD_ROW - 1).height = 10;

  // Column headings
  const head = ws.getRow(HEAD_ROW);
  COLUMNS.forEach((c, k) => {
    const cell = head.getCell(k + 1);
    cell.value = c.header;
    cell.font = { ...FONT, bold: true };
    cell.fill = HEADER_FILL;
    cell.border = BOX;
    cell.alignment = { ...align(c), wrapText: true };
  });
  head.height = 32;

  // One row per person
  p.items.forEach((item, i) => {
    const row = ws.getRow(FIRST_ROW + i);
    COLUMNS.forEach((c, k) => {
      const cell = row.getCell(k + 1);
      cell.value = item[c.key] ?? null;
      cell.font = c.key === "net_pay" ? { ...FONT, bold: true } : FONT;
      cell.border = BOX;
      cell.alignment = align(c);
      if (c.money) cell.numFmt = moneyFormat(item.currency, Number(item[c.key]));
    });
  });

  // A blank row, then a TOTAL row per currency (formulas over the rows above).
  const last = FIRST_ROW + p.items.length - 1;
  const cur = colLetter(COLUMNS.findIndex((c) => c.key === "currency") + 1);
  const several = p.totals.by_currency.length > 1;
  p.totals.by_currency.forEach((t, i) => {
    const row = ws.getRow(last + 2 + i);
    const cached = { monthly_salary: t.salaries, earned_salary: t.earned, additions: t.additions, deductions: t.deductions, net_pay: t.net };
    COLUMNS.forEach((c, k) => {
      const cell = row.getCell(k + 1);
      cell.font = { ...FONT, bold: true };
      cell.fill = TOTAL_FILL;
      cell.border = { ...BOX, top: { style: "medium", color: { argb: "FF6B7280" } } };
      cell.alignment = align(c);
      if (c.key === "employee_code") cell.value = several ? `TOTAL (${t.currency})` : "TOTAL";
      if (c.key === "full_name") cell.value = `${t.employees} ${t.employees === 1 ? "employee" : "employees"}`;
      if (c.key === "currency") cell.value = t.currency;
      if (TOTALLED.includes(c.key)) {
        const col = colLetter(k + 1);
        cell.value = { formula: `SUMIF($${cur}$${FIRST_ROW}:$${cur}$${last},"${t.currency}",${col}${FIRST_ROW}:${col}${last})`, result: cached[c.key] };
        cell.numFmt = moneyFormat(t.currency, cached[c.key]);
      }
    });
  });

  if (!p.items.length) return wb.xlsx.writeBuffer();
  ws.autoFilter = { from: { row: HEAD_ROW, column: 1 }, to: { row: last, column: COLUMNS.length } };
  return showOnlyFilterButtons(await wb.xlsx.writeBuffer(), (c) => c.filter);
}

module.exports = { buildPayrollWorkbook, workbookName, attachmentHeader };
