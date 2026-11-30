// Client copy of the server's field formatting, so the preview updates as HR types.
// The server does the same when it makes the PDF.

const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const numFmt = new Intl.NumberFormat("en-AE", { maximumFractionDigits: 2 });

export function formatFieldValue(field, value) {
  if (value === null || value === undefined || value === "") return null;
  if (field?.type === "date" && /^\d{4}-\d{2}-\d{2}/.test(String(value))) return dateFmt.format(new Date(`${String(value).slice(0, 10)}T00:00:00Z`));
  if (field?.type === "money" && !Number.isNaN(Number(value))) return `AED ${numFmt.format(Number(value))}`;
  if (field?.type === "number" && !Number.isNaN(Number(value))) return numFmt.format(Number(value));
  return String(value);
}

// ----- calculated fields (same rules as the server) -----
const KEY = "[a-z][a-z0-9_]{0,39}";
const TIMES = new RegExp(`^(${KEY})\\s*\\*\\s*(\\d+(?:\\.\\d+)?)$`);
const SUM = new RegExp(`^${KEY}(?:\\s*\\+\\s*${KEY})+$`);
const WORDS = new RegExp(`^words\\((${KEY})\\)$`);
export const isValidFormula = (f) => TIMES.test(f.trim()) || SUM.test(f.trim()) || WORDS.test(f.trim());

const toNumber = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function under1000(n) {
  const parts = [];
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} Hundred`);
    n %= 100;
  }
  if (n >= 20) parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ""));
  else if (n > 0) parts.push(ONES[n]);
  return parts.join(" ");
}
export function numberToWords(value) {
  const n = toNumber(value);
  if (n === null) return null;
  const whole = Math.floor(Math.abs(n));
  const fils = Math.round((Math.abs(n) - whole) * 100);
  if (whole === 0 && !fils) return "Zero";
  let rest = whole;
  const parts = [];
  for (const [size, name] of [
    [1e9, "Billion"],
    [1e6, "Million"],
    [1e3, "Thousand"],
  ]) {
    if (rest >= size) {
      parts.push(`${under1000(Math.floor(rest / size))} ${name}`);
      rest %= size;
    }
  }
  if (rest) parts.push(under1000(rest));
  let out = parts.join(" ");
  if (fils) out += `${out ? " and " : ""}${fils} Fils`;
  return out;
}

export function computeValues(fields, values) {
  const out = { ...values };
  for (let pass = 0; pass < 2; pass++) {
    for (const f of fields) {
      if (!f.formula) continue;
      const formula = f.formula.trim();
      let m;
      let result = null;
      if ((m = formula.match(TIMES))) {
        const n = toNumber(out[m[1]]);
        result = n === null ? null : Math.round(n * Number(m[2]) * 100) / 100;
      } else if (SUM.test(formula)) {
        const nums = formula.split("+").map((k) => toNumber(out[k.trim()]));
        result = nums.every((n) => n === null) ? null : Math.round(nums.reduce((s, n) => s + (n ?? 0), 0) * 100) / 100;
      } else if ((m = formula.match(WORDS))) result = numberToWords(out[m[1]]);
      out[f.key] = result ?? "";
    }
  }
  return out;
}

/** "basic_salary*12" -> "Basic salary × 12" using field labels. */
export function describeFormula(formula, fields) {
  const name = (k) => fields.find((f) => f.key === k)?.label ?? k;
  const f = formula.trim();
  let m;
  if ((m = f.match(TIMES))) return `${name(m[1])} × ${m[2]}`;
  if ((m = f.match(WORDS))) return `${name(m[1])} in words`;
  if (SUM.test(f)) return f.split("+").map((k) => name(k.trim())).join(" + ");
  return f;
}

/** Fill placeholders. `highlight` wraps values (and gaps) in marks for the on-screen preview. */
export function fillLetter(html, fields, rawValues, { highlight = false } = {}) {
  const values = computeValues(fields, rawValues);
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  doc.querySelectorAll("span[data-field]").forEach((el) => {
    const key = el.getAttribute("data-field");
    const field = fields.find((f) => f.key === key);
    const text = formatFieldValue(field, values?.[key]);
    if (!highlight) {
      el.replaceWith(doc.createTextNode(text ?? "__________"));
      return;
    }
    const mark = doc.createElement("mark");
    mark.className = text === null ? "letter-gap" : "letter-value";
    mark.textContent = text ?? field?.label ?? key;
    mark.title = field?.label ?? key;
    el.replaceWith(mark);
  });
  return doc.body.firstChild.innerHTML;
}

/** "Candidate name" -> "candidate_name" (unique among existing keys). */
export function keyFromLabel(label, existing) {
  let base = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "f_$1")
    .slice(0, 36) || "field";
  let key = base;
  let n = 2;
  while (existing.includes(key)) key = `${base}_${n++}`;
  return key;
}

export const FIELD_TYPES = [
  { value: "text", label: "Text" },
  { value: "date", label: "Date" },
  { value: "money", label: "Amount (AED)" },
  { value: "number", label: "Number" },
];
