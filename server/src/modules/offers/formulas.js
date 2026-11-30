// Fields whose value is worked out from other fields, so HR changes one number and the
// rest of the letter follows. Deliberately tiny grammar (no eval):
//   basic_salary*12            a field times a number
//   basic_salary+housing+…     the sum of fields
//   words(monthly_salary)      the amount in words, e.g. "Two Thousand"
const KEY = "[a-z][a-z0-9_]{0,39}";
const PATTERNS = {
  times: new RegExp(`^(${KEY})\\s*\\*\\s*(\\d+(?:\\.\\d+)?)$`),
  sum: new RegExp(`^${KEY}(?:\\s*\\+\\s*${KEY})+$`),
  words: new RegExp(`^words\\((${KEY})\\)$`),
};

function isValidFormula(f) {
  return typeof f === "string" && f.length <= 200 && Object.values(PATTERNS).some((re) => re.test(f.trim()));
}

function referencedKeys(f) {
  return (f.match(new RegExp(KEY, "g")) || []).filter((k) => k !== "words");
}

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
  if (n >= 20) {
    parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ""));
  } else if (n > 0) parts.push(ONES[n]);
  return parts.join(" ");
}

/** 2500 -> "Two Thousand Five Hundred"; 1250.5 -> "One Thousand Two Hundred Fifty and 50 Fils" */
function numberToWords(value) {
  const n = toNumber(value);
  if (n === null) return null;
  const whole = Math.floor(Math.abs(n));
  const fils = Math.round((Math.abs(n) - whole) * 100);
  if (whole === 0 && !fils) return "Zero";
  const scales = [
    [1e9, "Billion"],
    [1e6, "Million"],
    [1e3, "Thousand"],
  ];
  let rest = whole;
  const parts = [];
  for (const [size, name] of scales) {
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

/** Fill in every formula field from the typed-in values (two passes so formulas can use formulas). */
function computeValues(fields, values) {
  const out = { ...values };
  for (let pass = 0; pass < 2; pass++) {
    for (const f of fields) {
      if (!f.formula) continue;
      const formula = f.formula.trim();
      let m;
      let result = null;
      if ((m = formula.match(PATTERNS.times))) {
        const n = toNumber(out[m[1]]);
        result = n === null ? null : Math.round(n * Number(m[2]) * 100) / 100;
      } else if (PATTERNS.sum.test(formula)) {
        const nums = formula.split("+").map((k) => toNumber(out[k.trim()]));
        result = nums.every((n) => n === null) ? null : Math.round(nums.reduce((s, n) => s + (n ?? 0), 0) * 100) / 100;
      } else if ((m = formula.match(PATTERNS.words))) {
        result = numberToWords(out[m[1]]);
      }
      out[f.key] = result ?? "";
    }
  }
  return out;
}

module.exports = { isValidFormula, referencedKeys, computeValues, numberToWords, toNumber };
