// Turning an uploaded offer letter into a template.
//  1. Convert: Word via mammoth (page breaks kept); PDF via our layout reader, which also
//     cuts the letterhead out of the pages.
//  2. Find what changes per person. Gemini does it when a key is set; otherwise rules that
//     understand the usual offer-letter shapes: the "To," address block, "Label: value" and
//     two-column table rows, salary tables with Monthly/Yearly columns, and amounts in words.
//  3. Turn every occurrence of those values into fields. Yearly figures and amounts in words
//     become calculated fields, so HR only types the monthly numbers.
const mammoth = require("mammoth");
const JSZip = require("jszip");
const cheerio = require("cheerio");
const { generateJson, isConfigured, AiUnavailable } = require("../../lib/gemini");
const logger = require("../../lib/logger");
const { sanitizeLetterHtml, placeFields, textOf, FIELD_KEY } = require("./letterHtml");
const { analysePdf } = require("./pdfLayout");
const { numberToWords, toNumber } = require("./formulas");

/** Employee/company details a field can be filled from automatically. */
const SOURCES = {
  full_name: "Full name",
  first_name: "First name",
  designation: "Designation",
  department: "Department",
  joining_date: "Joining date",
  monthly_salary: "Monthly salary",
  nationality: "Nationality",
  national_id_number: "Home-country ID number",
  passport_number: "Passport number",
  home_address: "Home-country address",
  work_location: "Work location",
  employee_code: "Employee ID",
  probation_end_date: "Probation end date",
  employment_type: "Employment type",
  personal_email: "Personal email",
  phone: "Mobile number",
  company_name: "Company name",
  company_address: "Company address",
  today: "Today's date",
  manual: "Typed in by HR",
};
const TYPES = ["text", "date", "money", "number"];

// ----- conversion ------------------------------------------------------------------------

const PAGE_BREAK = "⁣PAGEBREAK⁣";

async function docxToHtml(buffer) {
  // Mark Word page breaks so they survive conversion, then turn the marks into <hr>.
  let input = buffer;
  try {
    const zip = await JSZip.loadAsync(buffer);
    const doc = zip.file("word/document.xml");
    if (doc) {
      const xml = await doc.async("string");
      const marked = xml.replace(/<w:br\s+w:type="page"\s*\/>/g, `<w:t>${PAGE_BREAK}</w:t>`);
      if (marked !== xml) {
        zip.file("word/document.xml", marked);
        input = await zip.generateAsync({ type: "nodebuffer" });
      }
    }
  } catch {
    /* not a readable zip: let mammoth report it */
  }
  const result = await mammoth.convertToHtml(
    { buffer: input },
    { convertImage: mammoth.images.imgElement((image) => image.read("base64").then((data) => ({ src: `data:${image.contentType};base64,${data}` }))) }
  );
  const html = result.value
    .replace(new RegExp(`<p>([^<]*)${PAGE_BREAK}([^<]*)</p>`, "g"), (_, a, b) => `${a.trim() ? `<p>${a}</p>` : ""}<hr>${b.trim() ? `<p>${b}</p>` : ""}`)
    .replaceAll(PAGE_BREAK, "");
  return sanitizeLetterHtml(html);
}

// ----- AI detection -------------------------------------------------------------------------

const FIELD_SCHEMA = {
  type: "object",
  properties: {
    fields: {
      type: "array",
      items: {
        type: "object",
        properties: {
          key: { type: "string", description: "snake_case, e.g. candidate_name" },
          label: { type: "string", description: "Short label HR will see, e.g. Candidate name" },
          type: { type: "string", enum: TYPES },
          source: { type: "string", enum: Object.keys(SOURCES) },
          examples: { type: "array", items: { type: "string" }, description: "Exact text as it appears in the letter, character for character" },
        },
        required: ["key", "label", "type", "source", "examples"],
      },
    },
  },
  required: ["fields"],
};

const SYSTEM = `You prepare offer letter templates for an HR team in the UAE.
Given one real offer letter, list every piece of text that would change from one person to the next:
the person's full name and first name, address, ID numbers, phone, email, position/designation, department,
employment type, place of work, every salary amount (monthly and yearly, basic, each allowance, gross, net),
amounts written in words, joining date, letter date, reference number, probation period, notice period.
Do NOT include text that stays the same for everyone (company name, standard clauses).
For "examples", copy the text EXACTLY as written in the letter so it can be found by search.
Pick "source" from the allowed list when the value comes from the employee record; otherwise "manual".
Use type "money" for amounts and "date" for dates.`;

function slug(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "f_$1")
    .slice(0, 36);
}

function cleanFields(raw) {
  const seen = new Set();
  return (raw || [])
    .map((f) => ({
      key: slug(f.key || f.label),
      label: String(f.label || f.key || "").slice(0, 80),
      type: TYPES.includes(f.type) ? f.type : "text",
      source: SOURCES[f.source] ? f.source : "manual",
      examples: (f.examples || []).map(String).filter((e) => e.trim().length >= 2).slice(0, 6),
    }))
    .filter((f) => FIELD_KEY.test(f.key) && !seen.has(f.key) && seen.add(f.key));
}

async function aiDetect(text) {
  const out = await generateJson({ system: SYSTEM, parts: [{ text: `Offer letter:\n"""\n${text.slice(0, 40000)}\n"""` }], schema: FIELD_SCHEMA });
  return cleanFields(out.fields);
}

// ----- rule-based detection -----------------------------------------------------------------

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec";
const DATE_RE = new RegExp(`\\b(\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS}),?\\s+\\d{4}|(?:${MONTHS})\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{4})\\b`);
const MONEY_RE = /\b(?:AED|Dhs?\.?|Dirhams?)\s?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\b\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?\s?(?:AED|Dirhams?)\b/i;
const WORDS_RE = /\b((?:One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve|Thirteen|Fourteen|Fifteen|Sixteen|Seventeen|Eighteen|Nineteen|Twenty|Thirty|Forty|Fifty|Sixty|Seventy|Eighty|Ninety|Hundred|Thousand|Million|and|[-\s])+?)\s+(?:UAE\s+)?Dirhams?\b/i;

// Label -> field. Order matters: specific before general.
const LABELS = [
  [/^date$/i, "letter_date", "Letter date", "date", "today"],
  [/^ref(erence)?\.?(\s*no\.?)?$/i, "reference_no", "Reference no.", "text", "manual"],
  [/aadh?aa?r/i, "national_id", "Aadhaar number", "text", "national_id_number"],
  [/cnic|citizenship|national id/i, "national_id", "National ID number", "text", "national_id_number"],
  [/passport/i, "passport_number", "Passport number", "text", "passport_number"],
  [/nationality/i, "nationality", "Nationality", "text", "nationality"],
  [/contact|mobile|phone|tel/i, "phone", "Contact number", "text", "phone"],
  [/e-?mail/i, "personal_email", "Email", "text", "personal_email"],
  [/designation|position|job title|^role$/i, "designation", "Designation", "text", "designation"],
  [/department/i, "department", "Department", "text", "department"],
  [/employment type|job type|type of employment/i, "employment_type", "Employment type", "text", "employment_type"],
  [/place of work|work location|^location$|based at/i, "work_location", "Place of work", "text", "work_location"],
  [/joining|start date|commencement/i, "joining_date", "Joining date", "date", "joining_date"],
  [/probation/i, "probation_period", "Probation period", "text", "manual"],
  [/notice/i, "notice_period", "Notice period", "text", "manual"],
  [/salary|remuneration|ctc|package/i, "monthly_salary", "Monthly salary", "money", "monthly_salary"],
];

// Salary-table row labels -> field names for the monthly amount.
const PAY_ROWS = [
  [/basic/i, "basic_salary", "Basic salary"],
  [/housing|accommodation allowance/i, "housing_allowance", "Housing allowance"],
  [/transport/i, "transport_allowance", "Transport allowance"],
  [/special/i, "special_allowance", "Special allowance"],
  [/other/i, "other_allowance", "Other allowance"],
  [/gross|total/i, "monthly_salary", "Monthly salary"],
  [/net|take.?home|on hand/i, "net_salary", "Net salary"],
];

class FieldSet {
  constructor() {
    this.list = [];
  }
  get(key) {
    return this.list.find((f) => f.key === key);
  }
  byExample(text) {
    return this.list.find((f) => f.examples.includes(text));
  }
  add(key, label, type, source, example, extra = {}) {
    if (!example || !String(example).trim()) return null;
    example = String(example).trim();
    const owner = this.byExample(example);
    if (owner) return owner; // the same text already belongs to a field
    let f = this.get(key);
    if (!f) {
      f = { key, label, type, source, examples: [], ...extra };
      this.list.push(f);
    }
    if (!f.examples.includes(example)) f.examples.push(example);
    return f;
  }
}

/** The part of a label's value worth turning into a field. */
function valueFor(type, value) {
  const v = value.trim().replace(/^[:\-–\s]+/, "");
  if (type === "date") return v.match(DATE_RE)?.[1] ?? null;
  if (type === "money") return v.match(MONEY_RE)?.[0] ?? null;
  // Free text: short values only, not sentences of policy text.
  return v.length && v.length <= 60 && v.split(/\s+/).length <= 8 ? v.replace(/[.,;]$/, "") : null;
}

function rulesDetect(html) {
  const $ = cheerio.load(html, null, false);
  const fs = new FieldSet();
  const blockText = (el) => $(el).text().replace(/\s+/g, " ").trim();
  const blocks = $("p, h1, h2, h3, h4, li")
    .filter((_, el) => !$(el).closest("td, th").length && !$(el).find("p").length)
    .map((_, el) => blockText(el))
    .get()
    .filter(Boolean);

  const applyLabel = (label, value) => {
    const rule = LABELS.find(([re]) => re.test(label.trim()));
    if (!rule) return false;
    const [, key, lbl, type, source] = rule;
    const v = valueFor(type, value);
    if (!v) return false;
    fs.add(key, lbl, type, source, v);
    return true;
  };

  // 1. "To," block: name, then address / ID / contact lines until the subject or greeting.
  const toIdx = blocks.findIndex((b) => /^to,?$/i.test(b));
  if (toIdx >= 0) {
    let addressN = 0;
    for (let i = toIdx + 1, n = 0; i < blocks.length && n < 8; i++, n++) {
      const b = blocks[i];
      if (/^(subject|sub|re)\b|^dear\b/i.test(b)) break;
      if (n === 0) {
        fs.add("candidate_name", "Candidate name", "text", "full_name", b.replace(/^(mr|mrs|ms|miss|dr)\.?\s+/i, ""));
        continue;
      }
      const m = b.match(/^([^:]{2,40}):\s*(.+)$/);
      if (m && applyLabel(m[1], m[2])) continue;
      if (!m && b.length <= 80) {
        addressN += 1;
        fs.add(addressN > 1 ? `address_${addressN}` : "candidate_address", addressN > 1 ? `Address line ${addressN}` : "Address", "text", addressN > 1 ? "manual" : "home_address", b);
      }
    }
  }

  // 2. Greeting: "Dear Vinod," -> first name (or full name if it matches).
  for (const b of blocks) {
    const m = b.match(/^Dear\s+(?:(?:Mr|Mrs|Ms|Miss|Dr)\.?\s+)?([A-Z][\w'-]+(?:\s+[A-Z][\w'-]+){0,3})\s*[,:]?$/);
    if (!m) continue;
    const full = fs.get("candidate_name")?.examples[0];
    if (full && full !== m[1] && full.startsWith(m[1])) fs.add("first_name", "First name", "text", "first_name", m[1]);
    else fs.add("candidate_name", "Candidate name", "text", "full_name", m[1]);
    break;
  }

  // 3. "Label: value" paragraphs (e.g. "Date: 17 October 2026", "Probation Period: 2 months").
  for (const b of blocks) {
    const m = b.match(/^(?:\d+[.)]\s*)?([A-Za-z][A-Za-z .&/()-]{1,40}?)\s*[:\-–]\s+(.{1,120})$/);
    if (m) applyLabel(m[1], m[2]);
  }

  // 3b. Common sentences: "the position of Sales Executive", "a probation period of six months",
  //     and a date on its own line at the top (the letter date).
  for (const b of blocks) {
    const pos = b.match(/\b(?:position|post|role)\s+of\s+(?:an?\s+)?["“]?([A-Z][\w&/-]*(?:\s+(?:[A-Z][\w&/-]*|of|and|&))*[A-Za-z])/);
    if (pos) fs.add("designation", "Designation", "text", "designation", pos[1]);
    const prob = b.match(/\bprobation(?:ary)?\s+period\s+of\s+((?:\w+\s+)?(?:\(\d+\)\s*)?months?)/i);
    if (prob) fs.add("probation_period", "Probation period", "text", "manual", prob[1]);
  }
  const firstDate = blocks.slice(0, 4).find((b) => DATE_RE.test(b) && b.replace(DATE_RE, "").replace(/^date\s*:?\s*/i, "").trim() === "");
  if (firstDate && !fs.get("letter_date")) fs.add("letter_date", "Letter date", "date", "today", firstDate.match(DATE_RE)[1]);

  // 4. Tables: two-column "Label | value" rows, and salary tables with Monthly/Yearly columns.
  $("table").each((_, table) => {
    const rows = $(table)
      .find("tr")
      .map((_, tr) => [
        $(tr)
          .find("td, th")
          .map((_, td) => blockText(td))
          .get(),
      ])
      .get();
    if (!rows.length) return;
    const header = rows[0];
    const yearlyCol = header.findIndex((h) => /year|annual|p\.?\s?a\.?$/i.test(h));
    const monthlyCol = header.findIndex((h) => /month|p\.?\s?m\.?$/i.test(h));

    rows.forEach((cells, r) => {
      if (cells.length < 2) return;
      const label = cells[0];
      if (cells.length === 2) applyLabel(label, cells[1]);

      // Salary rows: one field per monthly amount; yearly = monthly × 12.
      const payRule = PAY_ROWS.find(([re]) => re.test(label));
      cells.forEach((cell, c) => {
        if (c === 0) return;
        const amount = cell.match(MONEY_RE)?.[0];
        if (!amount || fs.byExample(amount)) return;
        if (c !== yearlyCol) {
          const [key, lbl] = payRule ? [payRule[1], payRule[2]] : [slug(label) || `amount_${r}`, label.slice(0, 60)];
          const free = !fs.get(key) || fs.get(key).examples.includes(amount);
          fs.add(free ? key : `${key}_${r}`, lbl, "money", key === "monthly_salary" ? "monthly_salary" : "manual", amount);
        } else {
          const monthlyAmount = (monthlyCol > 0 ? cells[monthlyCol] : cells[1])?.match(MONEY_RE)?.[0];
          const monthlyField = monthlyAmount ? fs.byExample(monthlyAmount) : null;
          if (monthlyField && toNumber(amount) === toNumber(monthlyAmount) * 12) {
            fs.add(`${monthlyField.key}_yearly`, `${monthlyField.label} (yearly)`, "money", "manual", amount, { formula: `${monthlyField.key}*12` });
          } else {
            fs.add(`${slug(label) || "amount"}_yearly`, `${label.slice(0, 50)} (yearly)`, "money", "manual", amount);
          }
        }
      });
    });
  });

  // 5. Other amounts in running text: reuse a field when the same amount is already known.
  const text = textOf(html);
  for (const m of text.matchAll(new RegExp(MONEY_RE.source, "gi"))) {
    if (fs.byExample(m[0].trim())) continue;
    const before = text.slice(Math.max(0, m.index - 80), m.index).toLowerCase();
    const rule = PAY_ROWS.find(([re]) => re.test(before.split("\n").pop() || before));
    const [key, lbl] = rule ? [rule[1], rule[2]] : ["monthly_salary", "Monthly salary"];
    if (!fs.get(key)) fs.add(key, lbl, "money", key === "monthly_salary" ? "monthly_salary" : "manual", m[0].trim());
  }

  // 6. Amounts in words: "(Two Thousand UAE Dirhams only)" -> calculated from the amount it spells.
  for (const m of text.matchAll(new RegExp(WORDS_RE.source, "gi"))) {
    const words = m[1].trim();
    if (!/^[A-Z]/.test(words) || fs.byExample(words)) continue;
    const target = fs.list.find((f) => f.type === "money" && !f.formula && f.examples.some((e) => numberToWords(e)?.toLowerCase() === words.toLowerCase()));
    if (target) fs.add(`${target.key}_in_words`, `${target.label} in words`, "text", "manual", words, { formula: `words(${target.key})` });
  }

  // 7. A date near "join" that wasn't labelled.
  if (!fs.get("joining_date")) {
    const m = text.match(new RegExp(`(?:join|commence|start|report)[^\\n]{0,60}?${DATE_RE.source}`, "i"));
    if (m) fs.add("joining_date", "Joining date", "date", "joining_date", m[1]);
  }

  return fs.list;
}

// ----- public -------------------------------------------------------------------------------

/**
 * Build a template from an uploaded file. kind: "docx" | "pdf".
 * Returns { html, fields, detectedBy, missing, notice, header, footer, marginMm, fontPt }.
 */
async function importLetter(buffer, kind) {
  let html;
  let layout = {};
  if (kind === "docx") {
    html = await docxToHtml(buffer);
  } else {
    layout = await analysePdf(buffer);
    html = sanitizeLetterHtml(layout.html);
  }

  if (!textOf(html).trim()) {
    return { html: "<p></p>", fields: [], detectedBy: "none", missing: [], notice: "No text could be read from this file. If it's a scanned image, upload the Word version instead.", ...layout };
  }

  let fields;
  let detectedBy = "rules";
  let notice = null;
  if (isConfigured()) {
    try {
      fields = await aiDetect(textOf(html));
      detectedBy = "ai";
      // Rules still provide calculated fields (yearly ×12, amounts in words).
      for (const r of rulesDetect(html).filter((f) => f.formula)) {
        const clash = fields.find((f) => f.examples.some((e) => r.examples.includes(e)));
        if (clash) Object.assign(clash, { formula: r.formula, type: r.type });
        else fields.push(r);
      }
    } catch (err) {
      if (!(err instanceof AiUnavailable)) throw err;
      logger.warn({ err: err.message }, "AI field detection unavailable, using rules");
      notice = `${err.message} Fields were found with built-in rules instead.`;
      fields = rulesDetect(html);
    }
  } else {
    fields = rulesDetect(html);
  }

  const placed = placeFields(html, fields);
  return {
    html: sanitizeLetterHtml(placed.html),
    fields: fields.filter((f) => !placed.missing.includes(f.key)).map(({ examples, ...f }) => f),
    detectedBy,
    missing: placed.missing,
    notice,
    header: layout.header ?? null,
    footer: layout.footer ?? null,
    marginMm: layout.marginMm,
    fontPt: layout.fontPt,
  };
}

/** Re-run detection on a template's current text (e.g. after AI was switched on). */
async function detectInHtml(html, existingFields) {
  const fields = isConfigured() ? await aiDetect(textOf(html)).catch(() => rulesDetect(html)) : rulesDetect(html);
  const fresh = fields.filter((f) => !existingFields.some((e) => e.key === f.key));
  const placed = placeFields(html, fresh);
  return {
    html: sanitizeLetterHtml(placed.html),
    fields: [...existingFields, ...fresh.filter((f) => !placed.missing.includes(f.key)).map(({ examples, ...f }) => f)],
    added: fresh.length - placed.missing.length,
    detectedBy: isConfigured() ? "ai" : "rules",
  };
}

module.exports = { importLetter, detectInHtml, rulesDetect, SOURCES, TYPES };
