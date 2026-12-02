// Bikram Sambat (BS), the Nepali calendar. Its month lengths (29–32 days) follow the
// official Nepali calendar and can't be worked out by formula, so they come from a table.
// Checked against two published tables and against 1 Baisakh (Nepali New Year) of
// 2070–2083 BS. Keep in step with client/src/lib/nepaliCalendar.js.
//
// Dates elsewhere in the app stay ordinary (AD) dates; this only converts them.

const FIRST_YEAR = 2070;
const LAST_YEAR = 2090;
const FIRST_DAY = "2013-04-14"; // 1 Baisakh 2070

const MONTHS = ["Baisakh", "Jestha", "Asar", "Shrawan", "Bhadra", "Ashwin", "Kartik", "Mangsir", "Poush", "Magh", "Falgun", "Chaitra"];

// Days in each month, Baisakh first.
const DAYS = {
  2070: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2071: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2072: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2073: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2074: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2075: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2076: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2077: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2078: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2079: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2080: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2081: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2082: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2083: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2084: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  2085: [31, 32, 31, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2086: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2087: [31, 31, 32, 31, 31, 31, 30, 30, 29, 30, 30, 30],
  2088: [30, 31, 32, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2089: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2090: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
};

const DAY_MS = 86400000;
const toMs = (ad) => Date.parse(`${ad}T00:00:00Z`);
const sum = (list) => list.reduce((a, b) => a + b, 0);
const pad = (n) => String(n).padStart(2, "0");

/** Days in a BS month, or null outside the table. */
function daysInMonth(year, month) {
  return DAYS[year]?.[month - 1] ?? null;
}

/** The AD date (YYYY-MM-DD) of a BS date, or null outside the table. */
function toAd(year, month, day = 1) {
  const len = daysInMonth(year, month);
  if (!len || day < 1 || day > len) return null;
  let n = day - 1;
  for (let y = FIRST_YEAR; y < year; y++) n += sum(DAYS[y]);
  for (let m = 1; m < month; m++) n += DAYS[year][m - 1];
  return new Date(toMs(FIRST_DAY) + n * DAY_MS).toISOString().slice(0, 10);
}

/** The BS date { year, month, day } of an AD date (YYYY-MM-DD), or null outside the table. */
function fromAd(ad) {
  let n = Math.round((toMs(ad) - toMs(FIRST_DAY)) / DAY_MS);
  if (!(n >= 0)) return null;
  for (let year = FIRST_YEAR; year <= LAST_YEAR; year++) {
    for (let month = 1; month <= 12; month++) {
      const len = DAYS[year][month - 1];
      if (n < len) return { year, month, day: n + 1 };
      n -= len;
    }
  }
  return null;
}

/** The BS month key ("2082-08") an AD date falls in, or null outside the table. */
function monthKeyOf(ad) {
  const d = fromAd(ad);
  return d ? `${d.year}-${pad(d.month)}` : null;
}

/** "2025-11-17" → "1 Mangsir 2082" (withYear false → "1 Mangsir"). */
function formatBs(ad, withYear = true) {
  const d = fromAd(ad);
  if (!d) return "";
  return `${d.day} ${MONTHS[d.month - 1]}${withYear ? ` ${d.year}` : ""}`;
}

module.exports = { FIRST_YEAR, LAST_YEAR, MONTHS, daysInMonth, toAd, fromAd, monthKeyOf, formatBs };
