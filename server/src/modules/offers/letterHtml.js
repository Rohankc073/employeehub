// Everything to do with letter HTML: cleaning it, turning detected values into
// field placeholders, and filling placeholders with a person's details.
const sanitizeHtml = require("sanitize-html");
const cheerio = require("cheerio");
const { computeValues } = require("./formulas");

const FIELD_KEY = /^[a-z][a-z0-9_]{0,39}$/;

/** Allow only simple document formatting. No scripts, links, styles beyond alignment, or remote images. */
function sanitizeLetterHtml(html) {
  return sanitizeHtml(html || "", {
    allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "s", "h1", "h2", "h3", "h4", "ul", "ol", "li", "table", "colgroup", "col", "thead", "tbody", "tr", "th", "td", "span", "img", "hr", "blockquote"],
    allowedAttributes: {
      span: ["data-field", "class"],
      img: ["src", "alt", "width", "height"],
      td: ["colspan", "rowspan", "colwidth"],
      th: ["colspan", "rowspan", "colwidth"],
      ol: ["start"],
      "*": ["style"],
    },
    allowedClasses: { span: ["field"] },
    allowedStyles: {
      "*": { "text-align": [/^(left|right|center|justify)$/] },
      col: { width: [/^\d{1,4}(\.\d+)?px$/], "min-width": [/^\d{1,4}(\.\d+)?px$/] },
      table: { width: [/^\d{1,4}(\.\d+)?px$/], "min-width": [/^\d{1,4}(\.\d+)?px$/] },
    },
    allowedSchemes: ["data"],
    allowedSchemesByTag: { img: ["data"] },
    allowProtocolRelative: false,
    exclusiveFilter: (frame) => frame.tag === "span" && frame.attribs["data-field"] && !FIELD_KEY.test(frame.attribs["data-field"]),
  });
}

/** Keys used by placeholders in this HTML, in order of first appearance. */
function fieldKeysIn(html) {
  const $ = cheerio.load(html, null, false);
  const keys = [];
  $("span[data-field]").each((_, el) => {
    const k = $(el).attr("data-field");
    if (!keys.includes(k)) keys.push(k);
  });
  return keys;
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Replace each field's example text (exactly as it appears in the letter) with a
 * placeholder. Works inside text nodes so the letter's formatting is untouched.
 * Returns the new HTML and the keys whose text couldn't be found.
 */
function placeFields(html, fields) {
  const $ = cheerio.load(html, null, false);
  const found = new Set();
  // Longest examples first so "AED 8,500" wins over "8,500".
  const targets = fields
    .flatMap((f) => (f.examples || []).filter(Boolean).map((text) => ({ key: f.key, label: f.label, text: String(text).trim() })))
    .filter((t) => t.text.length >= 2)
    .sort((a, b) => b.text.length - a.text.length);

  const walk = (node) => {
    $(node)
      .contents()
      .each((_, child) => {
        if (child.type === "text") {
          let value = child.data;
          let changed = false;
          for (const t of targets) {
            const re = new RegExp(escapeRegex(t.text), "g");
            if (re.test(value)) {
              value = value.replace(re, () => `\u0000${t.key}\u0001`);
              found.add(t.key);
              changed = true;
            }
          }
          if (changed) {
            const parts = value.split(/(\u0000[a-z0-9_]+\u0001)/).map((part) => {
              const m = part.match(/^\u0000([a-z0-9_]+)\u0001$/);
              if (!m) return escapeText(part);
              const f = fields.find((x) => x.key === m[1]);
              return `<span data-field="${m[1]}" class="field">${escapeText(f?.label || m[1])}</span>`;
            });
            $(child).replaceWith(parts.join(""));
          }
        } else if (child.type === "tag" && !(child.name === "span" && child.attribs["data-field"])) {
          walk(child);
        }
      });
  };
  walk($.root());
  return { html: $.html(), missing: fields.filter((f) => !found.has(f.key)).map((f) => f.key) };
}

function escapeText(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const moneyFmt = new Intl.NumberFormat("en-AE", { maximumFractionDigits: 2 });

function formatValue(field, value) {
  if (value === null || value === undefined || value === "") return null;
  if (field?.type === "date" && /^\d{4}-\d{2}-\d{2}/.test(String(value))) return dateFmt.format(new Date(`${String(value).slice(0, 10)}T00:00:00Z`));
  if (field?.type === "money" && !Number.isNaN(Number(value))) return `AED ${moneyFmt.format(Number(value))}`;
  if (field?.type === "number" && !Number.isNaN(Number(value))) return moneyFmt.format(Number(value));
  return String(value);
}

/** Put each person's values into the placeholders. Empty values become a blank line to fill by hand. */
function fillFields(html, fields, rawValues) {
  const values = computeValues(fields, rawValues);
  const $ = cheerio.load(html, null, false);
  $("span[data-field]").each((_, el) => {
    const key = $(el).attr("data-field");
    const field = fields.find((f) => f.key === key);
    const text = formatValue(field, values?.[key]);
    $(el).replaceWith(text === null ? "__________" : escapeText(text));
  });
  return $.html();
}

/** Plain text of the letter, for sending to the AI. */
function textOf(html) {
  const $ = cheerio.load(html, null, false);
  $("br").replaceWith("\n");
  $("td, th").each((_, el) => {
    $(el).find("p").last().append("\t");
    if (!$(el).find("p").length) $(el).append("\t");
  });
  $("p, h1, h2, h3, h4, li, tr").each((_, el) => {
    if (!$(el).closest("td, th").length) $(el).append("\n");
  });
  return $.root()
    .text()
    .replace(/[ \t]*\t[ \t]*/g, "\t")
    .replace(/\t\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

module.exports = { sanitizeLetterHtml, fieldKeysIn, placeFields, fillFields, formatValue, textOf, FIELD_KEY, escapeText };
