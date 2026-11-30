const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES = [
  [1e9, "billion"],
  [1e6, "million"],
  [1e3, "thousand"],
];

function under1000(n) {
  const out = [];
  if (n >= 100) {
    out.push(`${ONES[Math.floor(n / 100)]} hundred`);
    n %= 100;
  }
  if (n >= 20) {
    out.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ""));
  } else if (n > 0) out.push(ONES[n]);
  return out.join(" ");
}

export function intToWords(n) {
  n = Math.floor(Math.abs(n));
  if (n === 0) return "zero";
  const parts = [];
  for (const [size, name] of SCALES) {
    if (n >= size) {
      parts.push(`${under1000(Math.floor(n / size))} ${name}`);
      n %= size;
    }
  }
  if (n) parts.push(under1000(n));
  return parts.join(" ");
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** 1370.5 → "One thousand three hundred seventy dirhams and fifty fils only" */
export function amountInWords(amount, currency = "AED") {
  const neg = amount < 0;
  const total = Math.round(Math.abs(amount) * 100);
  const whole = Math.floor(total / 100);
  const cents = total % 100;
  const [major, minor] = currency === "AED" ? ["dirham", "fils"] : [currency, "cents"];
  let s = `${intToWords(whole)} ${major}${whole === 1 || currency !== "AED" ? "" : "s"}`;
  if (cents) s += ` and ${intToWords(cents)} ${minor}`;
  return `${neg ? "Minus " : ""}${cap(s)} only`;
}
