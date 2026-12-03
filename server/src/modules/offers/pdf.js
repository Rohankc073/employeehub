// HTML letter -> A4 PDF on the company letterhead, using headless Chrome.
// One shared browser, at most 2 renders at a time, JavaScript off and all network
// requests blocked (only inline data: images load), so letter content can't reach out.
const puppeteer = require("puppeteer-core");
const env = require("../../config/env");
const logger = require("../../lib/logger");
const storage = require("../../lib/storage");
const { AppError } = require("../../lib/errors");

let browserPromise = null;

function getBrowser() {
  if (!browserPromise) {
    browserPromise = puppeteer
      .launch({ executablePath: env.CHROME_PATH, headless: true, args: ["--no-sandbox", "--disable-gpu", "--font-render-hinting=none"] })
      .then((b) => {
        b.on("disconnected", () => (browserPromise = null));
        return b;
      })
      .catch((err) => {
        browserPromise = null;
        logger.error({ err }, "could not start Chrome for PDFs");
        throw new AppError(503, "PDF_UNAVAILABLE", "PDFs aren't set up on this server yet. Whoever runs the server can fix it by running deploy/update.sh.");
      });
  }
  return browserPromise;
}

const MAX_CONCURRENT = 2;
let running = 0;
const queue = [];
async function withSlot(fn) {
  if (running >= MAX_CONCURRENT) await new Promise((resolve) => queue.push(resolve));
  running += 1;
  try {
    return await fn();
  } finally {
    running -= 1;
    queue.shift()?.();
  }
}

async function imageDataUrl(key) {
  if (!key) return null;
  const buf = await storage.read(key).catch(() => null);
  if (!buf) return null;
  const mime = buf[0] === 0x89 ? "image/png" : buf[0] === 0xff ? "image/jpeg" : "image/webp";
  return `data:${mime};base64,${buf.toString("base64")}`;
}

const letterCss = (fontPt) => `
  @page { size: A4; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: Aptos, Calibri, Carlito, "Helvetica Neue", Arial, sans-serif; font-size: ${fontPt}pt; line-height: 1.22; color: #1d2033; margin: 0; }
  hr { border: 0; height: 0; margin: 0; break-after: page; page-break-after: always; }
  p { margin: 0 0 8pt; }
  h1, h2, h3, h4 { margin: 12pt 0 6pt; line-height: 1.25; }
  h1 { font-size: 16pt; } h2 { font-size: 14pt; } h3 { font-size: 12pt; }
  ul, ol { margin: 0 0 8pt; padding-left: 18pt; }
  table { border-collapse: collapse; width: 100%; max-width: 100%; table-layout: fixed; margin: 0 0 8pt; }
  li { margin: 0 0 4pt; }
  li p { margin: 0; }
  td, th { border: 0.6pt solid #1d2033; padding: 1pt 5pt; text-align: left; vertical-align: top; }
  td p, th p { margin: 0; }
  th { background: #f2f3f7; }
  img { max-width: 100%; }
  tr, img { page-break-inside: avoid; }
`;

/**
 * letter: { html, header_image_key, footer_image_key, header_height_mm, footer_height_mm }
 * Returns a PDF Buffer.
 */
async function renderPdf(letter) {
  const [header, footer] = await Promise.all([imageDataUrl(letter.header_image_key), imageDataUrl(letter.footer_image_key)]);
  const headerMm = header ? Number(letter.header_height_mm) : 18;
  const footerMm = footer ? Number(letter.footer_height_mm) : 15;
  const sideMm = Number(letter.margin_mm ?? 18);
  const fontPt = Number(letter.font_size_pt ?? 11);

  const band = (src, mm) =>
    src
      ? `<div style="width:100%;height:${mm}mm;margin:0;padding:0;-webkit-print-color-adjust:exact"><img src="${src}" style="width:100%;height:${mm}mm;object-fit:contain;object-position:center;display:block"></div>`
      : "<div></div>";

  return withSlot(async () => {
    const browser = await getBrowser();
    const page = await browser.newPage();
    try {
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on("request", (req) => (req.url().startsWith("data:") || req.url() === "about:blank" ? req.continue() : req.abort()));
      await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${letterCss(fontPt)}</style></head><body>${letter.html}</body></html>`, {
        waitUntil: "load",
        timeout: 20_000,
      });
      const pdf = await page.pdf({
        format: "A4",
        printBackground: true,
        displayHeaderFooter: true,
        headerTemplate: `<style>#header{padding:0!important}</style>${band(header, headerMm)}`,
        footerTemplate: footer
          ? `<style>#footer{padding:0!important}</style>${band(footer, footerMm)}`
          : `<div style="width:100%;font-size:8pt;color:#9497a8;text-align:center;font-family:Arial">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>`,
        // A letterhead cut from the original letter already includes its white space.
        margin: { top: `${headerMm + (header ? 2 : 6)}mm`, bottom: `${footerMm + 6}mm`, left: `${sideMm}mm`, right: `${sideMm}mm` },
        timeout: 30_000,
      });
      return Buffer.from(pdf);
    } finally {
      await page.close().catch(() => {});
    }
  });
}

/**
 * Any full HTML document -> PDF, in the same locked-down page (no JavaScript, no network).
 * options are passed to Chrome's page.pdf (format, landscape, margins, footer...).
 */
async function htmlToPdf(html, options = {}) {
  return withSlot(async () => {
    const browser = await getBrowser();
    const page = await browser.newPage();
    try {
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on("request", (req) => (req.url().startsWith("data:") || req.url() === "about:blank" ? req.continue() : req.abort()));
      await page.setContent(html, { waitUntil: "load", timeout: 20_000 });
      return Buffer.from(await page.pdf({ format: "A4", printBackground: true, timeout: 30_000, ...options }));
    } finally {
      await page.close().catch(() => {});
    }
  });
}

async function closeBrowser() {
  const p = browserPromise;
  browserPromise = null;
  if (p) await p.then((b) => b.close()).catch(() => {});
}

module.exports = { renderPdf, htmlToPdf, closeBrowser };
