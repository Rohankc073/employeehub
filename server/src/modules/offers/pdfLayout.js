// Reads a letter PDF (usually exported from Word) and rebuilds it for the editor:
//  - Letterhead: the band at the top and bottom that is pixel-identical on every page
//    (logo, coloured bars, address) is cut out as images and reused on every new letter.
//  - Body: text lines become paragraphs (bold/italic kept), bullets become lists,
//    bordered tables are rebuilt from the drawn lines (merged cells included),
//    pictures such as a stamp/signature are kept, and an obvious new section page
//    (e.g. "Annexure A") becomes a page break.
const { PDFParse } = require("pdf-parse");
const { createCanvas, loadImage, ImageData } = require("@napi-rs/canvas");
const { escapeText } = require("./letterHtml");

const SCALE = 2; // render at 144 dpi for crisp letterheads
const PT_TO_MM = 25.4 / 72;
const PX_PER_PT = 96 / 72;

let pdfjsPromise = null;
const pdfjs = () => (pdfjsPromise ??= import("pdfjs-dist/legacy/build/pdf.mjs"));

// ----- page images & letterhead -------------------------------------------------------------

async function renderPages(buffer) {
  const parser = new PDFParse({ data: buffer });
  try {
    const shots = await parser.getScreenshot({ scale: SCALE });
    return Promise.all(
      shots.pages.map(async (p) => {
        const img = await loadImage(Buffer.from(p.data));
        const canvas = createCanvas(img.width, img.height);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, img.width, img.height);
        ctx.drawImage(img, 0, 0);
        return { canvas, width: img.width, height: img.height, data: ctx.getImageData(0, 0, img.width, img.height).data };
      })
    );
  } finally {
    await parser.destroy?.();
  }
}

function rowHasInk(page, y) {
  const { data, width } = page;
  let ink = 0;
  for (let x = 0, i = y * width * 4; x < width; x++, i += 4) {
    if (data[i] < 225 || data[i + 1] < 225 || data[i + 2] < 225) ink++;
  }
  return ink > 1;
}

const pixelDiffers = (a, b, i) => Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 60;

/** Differing pixels in a row, and how wide the differing stretch is. */
function rowDiff(a, b, y) {
  const w = a.width;
  let count = 0;
  let first = -1;
  let last = -1;
  for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
    if (pixelDiffers(a, b, i)) {
      count++;
      if (first < 0) first = x;
      last = x;
    }
  }
  return { count, span: first < 0 ? 0 : last - first + 1 };
}

// Rows count as letterhead when they match on every page, or differ only in a small
// patch (a page number), which is erased from the cut-out.
function rowShared(pages, y) {
  return pages.every((p) => {
    const d = rowDiff(pages[0], p, y);
    return d.count <= p.width * 0.002 || d.span <= p.width * 0.08;
  });
}

function cropPng(pages, y0, y1) {
  const page = pages[0];
  const h = Math.max(1, y1 - y0);
  const out = createCanvas(page.width, h);
  const ctx = out.getContext("2d");
  ctx.drawImage(page.canvas, 0, y0, page.width, h, 0, 0, page.width, h);
  if (pages.length > 1) {
    // White out anything that changes from page to page (page numbers, dates).
    const img = ctx.getImageData(0, 0, page.width, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < page.width; x++) {
        const i = ((y0 + y) * page.width + x) * 4;
        if (pages.some((p) => pixelDiffers(page, p, i))) {
          const j = (y * page.width + x) * 4;
          img.data[j] = img.data[j + 1] = img.data[j + 2] = 255;
        }
      }
    ctx.putImageData(img, 0, 0);
  }
  return out.toBuffer("image/png");
}

/**
 * Top/bottom letterhead bands, in rendered pixels.
 * Several pages: rows identical on all pages. One page: an inked block in the top/bottom
 * fifth that holds a picture or drawing and is separated from the text by white space.
 */
function findBands(pages, firstPage) {
  const p0 = pages[0];
  const H = p0.height;
  let top = 0;
  let bottom = H;

  if (pages.length > 1 && pages.every((p) => p.width === p0.width && p.height === H)) {
    while (top < H * 0.4 && rowShared(pages, top)) top++;
    while (bottom > Math.max(top, H * 0.6) && rowShared(pages, bottom - 1)) bottom--;
  } else {
    const art = [...firstPage.images, ...firstPage.rects.filter((r) => r.w > 20 && r.h > 2)].map((r) => ({ y0: r.y * SCALE, y1: (r.y + r.h) * SCALE }));
    const textTop = Math.min(...firstPage.lines.map((l) => (l.baseline - l.size) * SCALE), H);
    const textBottom = Math.max(...firstPage.lines.map((l) => (l.baseline + 3) * SCALE), 0);
    if (art.some((a) => a.y1 < textTop && a.y1 < H * 0.25)) top = Math.max(0, Math.floor(textTop - 2 * SCALE));
    const footArt = art.filter((a) => a.y0 > textBottom && a.y0 > H * 0.8);
    if (footArt.length) bottom = Math.min(H, Math.ceil(Math.min(...footArt.map((a) => a.y0)) - 2 * SCALE));
  }

  const inkIn = (y0, y1) => {
    for (let y = y0; y < y1; y++) if (rowHasInk(p0, y)) return true;
    return false;
  };
  // Leave a small gap between the letterhead and where the body text begins.
  const header = top > 8 && inkIn(0, top) ? { y0: 0, y1: Math.max(1, top - 2) } : null;
  let footer = null;
  if (bottom < H - 8 && inkIn(bottom, H)) {
    // Start the footer at its first inked row (less a little), not at the blank page above it.
    let y = bottom;
    while (y < H && !rowHasInk(p0, y)) y++;
    footer = { y0: Math.max(bottom, y - Math.round(3 * SCALE)), y1: H };
  }
  return { header, footer, topPt: top / SCALE, bottomPt: bottom / SCALE };
}

// ----- text, drawings and pictures -------------------------------------------------------------

const multiply = (m, n) => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

function bboxOf(m, x0, y0, x1, y1, pageH) {
  const pts = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => pageH - p[1]); // top-based
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

function imageToPng(obj) {
  if (!obj?.data || !obj.width || !obj.height) return null;
  const { width, height, data, kind } = obj;
  let rgba;
  if (kind === 3) rgba = new Uint8ClampedArray(data);
  else if (kind === 2) {
    rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0, j = 0; i < width * height; i++, j += 3) {
      rgba[i * 4] = data[j];
      rgba[i * 4 + 1] = data[j + 1];
      rgba[i * 4 + 2] = data[j + 2];
      rgba[i * 4 + 3] = 255;
    }
  } else return null;
  const canvas = createCanvas(width, height);
  canvas.getContext("2d").putImageData(new ImageData(rgba, width, height), 0, 0);
  return canvas.toBuffer("image/png");
}

function resolveObj(page, id) {
  return new Promise((resolve) => {
    const store = id.startsWith("g_") ? page.commonObjs : page.objs;
    const timer = setTimeout(() => resolve(null), 5000);
    try {
      store.get(id, (obj) => {
        clearTimeout(timer);
        resolve(obj);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

async function readPage(lib, page) {
  const vp = page.getViewport({ scale: 1 });
  const H = vp.height;
  const ops = await page.getOperatorList();
  const tc = await page.getTextContent();

  const fontName = (id) => {
    try {
      return page.commonObjs.get(id)?.name || "";
    } catch {
      return "";
    }
  };

  const items = tc.items
    .filter((it) => typeof it.str === "string" && it.str.length)
    .map((it) => {
      const [, , c, d, e, f] = it.transform;
      const name = fontName(it.fontName);
      return {
        str: it.str,
        x: e,
        w: it.width,
        baseline: H - f,
        size: Math.round((Math.hypot(c, d) || it.height || 11) * 10) / 10,
        bold: /bold|black|heavy|semibold|demi/i.test(name),
        italic: /italic|oblique/i.test(name),
      };
    });

  // Walk drawing operations to find ruled lines (table borders) and pictures.
  const O = lib.OPS;
  const paintOps = new Set([O.fill, O.eoFill, O.stroke, O.fillStroke, O.eoFillStroke, O.closeStroke, O.closeFillStroke, O.closeEOFillStroke]);
  const rects = [];
  const images = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i];
    if (fn === O.save) stack.push(ctm);
    else if (fn === O.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (fn === O.transform) ctm = multiply(args, ctm);
    else if (fn === O.constructPath) {
      const [paint, , minMax] = args;
      if (paintOps.has(paint) && minMax) rects.push(bboxOf(ctm, minMax[0], minMax[1], minMax[2], minMax[3], H));
    } else if (fn === O.paintImageXObject) {
      images.push({ ...bboxOf(ctm, 0, 0, 1, 1, H), id: args[0] });
    }
  }
  // Pictures may still be decoding; wait for each (briefly) before converting.
  for (const im of images) im.png = imageToPng(await resolveObj(page, im.id));
  return { width: vp.width, height: H, items, rects, images };
}

// ----- lines & paragraphs ----------------------------------------------------------------------

const BULLET = /^[•●▪◦‣∙·o-]$/;

function buildLines(items) {
  const sorted = [...items].sort((a, b) => a.baseline - b.baseline || a.x - b.x);
  const lines = [];
  for (const it of sorted) {
    const line = lines.find((l) => Math.abs(l.baseline - it.baseline) <= Math.max(2, it.size * 0.35));
    if (line) line.items.push(it);
    else lines.push({ baseline: it.baseline, items: [it] });
  }
  return lines
    .map((l) => {
      const its = l.items.sort((a, b) => a.x - b.x);
      const runs = [];
      let lastEnd = null;
      for (const it of its) {
        const needsSpace = lastEnd !== null && it.x - lastEnd > it.size * 0.18;
        const text = it.str;
        const prev = runs[runs.length - 1];
        const spacer = needsSpace && prev && !/\s$/.test(prev.text) && !/^\s/.test(text) ? " " : "";
        if (prev && prev.bold === it.bold && prev.italic === it.italic) prev.text += spacer + text;
        else {
          if (spacer && prev) prev.text += spacer;
          runs.push({ text, bold: it.bold, italic: it.italic });
        }
        lastEnd = it.x + it.w;
      }
      const visible = its.filter((it) => it.str.trim());
      if (!visible.length) return null;
      const size = Math.max(...visible.map((it) => it.size));
      const line = {
        baseline: l.baseline,
        size,
        x0: visible[0].x,
        x1: Math.max(...visible.map((it) => it.x + it.w)),
        runs: trimRuns(runs),
        bullet: false,
        number: null,
        textX: visible[0].x,
      };
      // "•   Text": the bullet glyph is its own item with a gap after it.
      if (BULLET.test(visible[0].str.trim()) && visible[1] && visible[1].x - (visible[0].x + visible[0].w) > 3) {
        line.bullet = true;
        line.textX = visible[1].x;
        line.runs = trimRuns(dropLeading(line.runs, visible[0].str));
      } else {
        // "1.   Text" / "a)  Text": a list number followed by a gap.
        const m = visible[0].str.trim().match(/^\(?(\d{1,2})[.)]$/);
        if (m && visible[1] && visible[1].x - (visible[0].x + visible[0].w) > 3) {
          line.number = Number(m[1]);
          line.textX = visible[1].x;
          line.runs = trimRuns(dropLeading(line.runs, visible[0].str));
        }
      }
      return line;
    })
    .filter(Boolean);
}

function dropLeading(runs, prefix) {
  const out = runs.map((r) => ({ ...r }));
  out[0].text = out[0].text.replace(new RegExp(`^\\s*${prefix.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*`), "");
  return out.filter((r) => r.text.length);
}

function trimRuns(runs) {
  const out = runs.map((r) => ({ ...r, text: r.text.replace(/\s+/g, " ") })).filter((r) => r.text.length);
  if (out.length) {
    out[0].text = out[0].text.replace(/^\s+/, "");
    out[out.length - 1].text = out[out.length - 1].text.replace(/\s+$/, "");
  }
  return out.filter((r) => r.text.length);
}

const runsHtml = (runs) =>
  runs
    .map((r) => {
      let t = escapeText(r.text);
      if (r.italic) t = `<em>${t}</em>`;
      if (r.bold) t = `<strong>${t}</strong>`;
      return t;
    })
    .join("")
    .replace(/<\/strong><strong>/g, "")
    .replace(/<\/em><em>/g, "");

function joinRuns(a, b) {
  if (!a.length) return b;
  const out = a.map((r) => ({ ...r }));
  const last = out[out.length - 1];
  const glue = /-$/.test(last.text) ? "" : " ";
  const [first, ...rest] = b;
  if (first && first.bold === last.bold && first.italic === last.italic) last.text += glue + first.text;
  else {
    last.text += glue;
    if (first) out.push(first);
  }
  return [...out, ...rest];
}

// ----- tables from ruled lines -------------------------------------------------------------------

function cluster(values, tol) {
  const sorted = [...values].sort((a, b) => a - b);
  const groups = [];
  for (const v of sorted) {
    const g = groups[groups.length - 1];
    if (g && v - g[g.length - 1] <= tol) g.push(v);
    else groups.push([v]);
  }
  return groups.map((g) => g.reduce((s, v) => s + v, 0) / g.length);
}

function findTables(rects) {
  const hs = rects.filter((r) => r.h <= 2.5 && r.w > 6).map((r) => ({ y: r.y + r.h / 2, x0: r.x, x1: r.x + r.w }));
  const vs = rects.filter((r) => r.w <= 2.5 && r.h > 6).map((r) => ({ x: r.x + r.w / 2, y0: r.y, y1: r.y + r.h }));
  if (hs.length < 2 || vs.length < 2) return [];

  // Group touching lines into tables.
  const all = [...hs.map((h) => ({ t: "h", ...h })), ...vs.map((v) => ({ t: "v", ...v }))];
  const parent = all.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const touch = (h, v) => h.x0 - 2 <= v.x && v.x <= h.x1 + 2 && v.y0 - 2 <= h.y && h.y <= v.y1 + 2;
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      const hit = a.t !== b.t ? (a.t === "h" ? touch(a, b) : touch(b, a)) : false;
      if (hit) parent[find(i)] = find(j);
    }
  const groups = new Map();
  all.forEach((s, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(s);
  });

  const tables = [];
  for (const segs of groups.values()) {
    const H = segs.filter((s) => s.t === "h");
    const V = segs.filter((s) => s.t === "v");
    if (H.length < 2 || V.length < 2) continue;
    const ys = cluster(H.map((h) => h.y), 1.5);
    const xs = cluster(V.map((v) => v.x), 1.5);
    if (ys.length < 2 || xs.length < 2) continue;
    const rows = [];
    for (let i = 0; i < ys.length - 1; i++) {
      const y0 = ys[i];
      const y1 = ys[i + 1];
      if (y1 - y0 < 3) continue;
      const mid = (y0 + y1) / 2;
      const cuts = xs.filter((x, k) => k === 0 || k === xs.length - 1 || V.some((v) => Math.abs(v.x - x) <= 1.5 && v.y0 - 1 <= mid && v.y1 + 1 >= mid));
      const cells = [];
      for (let c = 0; c < cuts.length - 1; c++) {
        const span = xs.filter((x) => x > cuts[c] + 0.5 && x < cuts[c + 1] - 0.5).length + 1;
        cells.push({ x0: cuts[c], x1: cuts[c + 1], colspan: span, lines: [] });
      }
      rows.push({ y0, y1, cells });
    }
    if (rows.length) tables.push({ x0: xs[0], x1: xs[xs.length - 1], y0: ys[0], y1: ys[ys.length - 1], xs, rows });
  }
  return tables;
}

function tableHtml(table) {
  // Column widths in CSS px, kept from the original so rows wrap the same way.
  const widths = table.xs.slice(1).map((x, i) => Math.round((x - table.xs[i]) * PX_PER_PT));
  const colIndex = (x) => table.xs.findIndex((gx) => Math.abs(gx - x) <= 1.5);
  const rows = table.rows.map((row) => {
    const cells = row.cells.map((cell) => {
      const lines = cell.lines.sort((a, b) => a.baseline - b.baseline);
      let runs = [];
      for (const l of lines) runs = joinRuns(runs, l.runs);
      let align = "";
      if (lines.length) {
        const left = Math.min(...lines.map((l) => l.x0)) - cell.x0;
        const right = cell.x1 - Math.max(...lines.map((l) => l.x1));
        if (left > right * 2 + 6) align = "right";
        else if (Math.abs(left - right) < 5 && left > 8) align = "center";
      }
      const first = Math.max(0, colIndex(cell.x0));
      const colwidth = widths.slice(first, first + cell.colspan).join(",");
      const attrs = `${cell.colspan > 1 ? ` colspan="${cell.colspan}"` : ""}${colwidth ? ` colwidth="${colwidth}"` : ""}`;
      // Alignment goes on the paragraph so the editor keeps it.
      return `<td${attrs}><p${align ? ` style="text-align:${align}"` : ""}>${runsHtml(trimRuns(runs))}</p></td>`;
    });
    return `<tr>${cells.join("")}</tr>`;
  });
  const total = widths.reduce((s, w) => s + w, 0);
  return `<table style="width:${total}px"><colgroup>${widths.map((w) => `<col style="width:${w}px">`).join("")}</colgroup><tbody>${rows.join("")}</tbody></table>`;
}

// ----- whole document --------------------------------------------------------------------------

async function analysePdf(buffer) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(buffer), disableFontFace: true, isEvalSupported: false, verbosity: 0 }).promise;
  const raw = [];
  try {
    for (let n = 1; n <= Math.min(doc.numPages, 30); n++) {
      const page = await doc.getPage(n);
      raw.push(await readPage(lib, page));
      page.cleanup();
    }
  } finally {
    await doc.destroy();
  }

  const pages = raw.map((p) => ({ ...p, lines: buildLines(p.items) }));
  const images = await renderPages(buffer);
  const bands = findBands(images, pages[0]);
  const inBody = (y0, y1) => (y0 + y1) / 2 > bands.topPt && (y0 + y1) / 2 < bands.bottomPt;

  // Page geometry from the body text.
  const bodyLines = pages.flatMap((p) => p.lines.filter((l) => inBody(l.baseline - l.size, l.baseline)));
  if (!bodyLines.length) return { html: "", header: null, footer: null, marginMm: 18, fontPt: 11 };
  const L = Math.min(...bodyLines.map((l) => l.x0));
  const R = Math.max(...bodyLines.map((l) => l.x1));
  const sizes = bodyLines.map((l) => Math.round(l.size * 2) / 2);
  const base = sizes.sort((a, b) => sizes.filter((s) => s === b).length - sizes.filter((s) => s === a).length)[0];

  const htmlParts = [];
  const pageTops = [];
  let prevPageEndedEarly = false;

  pages.forEach((page, pi) => {
    const tables = findTables(page.rects.filter((r) => inBody(r.y, r.y + r.h)));
    const lines = page.lines.filter((l) => inBody(l.baseline - l.size, l.baseline));

    // Put text inside tables into their cells.
    const flowLines = [];
    for (const l of lines) {
      const t = tables.find((tb) => l.baseline > tb.y0 && l.baseline < tb.y1 + 1 && l.x0 >= tb.x0 - 2 && l.x1 <= tb.x1 + 2);
      if (!t) {
        flowLines.push(l);
        continue;
      }
      const row = t.rows.find((r) => l.baseline > r.y0 && l.baseline <= r.y1 + 1);
      if (!row) continue;
      // A line can cross cells when items sit in different columns; split by cell.
      for (const cell of row.cells) {
        const its = page.items.filter((it) => Math.abs(it.baseline - l.baseline) <= Math.max(2, it.size * 0.35) && it.x + it.w / 2 >= cell.x0 && it.x + it.w / 2 <= cell.x1);
        if (!its.length) continue;
        const [cl] = buildLines(its);
        if (cl) cell.lines.push(cl);
      }
    }

    const pics = page.images.filter((im) => im.png && inBody(im.y, im.y + im.h) && im.w > 20 && im.h > 20);
    const blocks = [
      ...flowLines.map((l) => ({ kind: "line", top: l.baseline - l.size, line: l })),
      ...tables.map((t) => ({ kind: "table", top: t.y0, table: t })),
      ...pics.map((im) => ({ kind: "image", top: im.y + im.h / 2, image: im })),
    ].sort((a, b) => a.top - b.top);
    if (!blocks.length) return;

    const firstTop = blocks[0].top;
    pageTops.push(firstTop);
    const lastBottom = Math.max(...blocks.map((b) => (b.kind === "table" ? b.table.y1 : b.kind === "image" ? b.image.y + b.image.h : b.line.baseline)));

    // Page break before a page that starts a new section lower than usual, or after one that ended early.
    if (pi > 0 && htmlParts.length) {
      const first = blocks[0];
      const startsSection = first.kind === "line" && first.line.runs.every((r) => r.bold) && Math.abs((first.line.x0 + first.line.x1) / 2 - (L + R) / 2) < 8;
      const median = [...pageTops].sort((a, b) => a - b)[Math.floor(pageTops.length / 2)];
      if (prevPageEndedEarly || (startsSection && firstTop > median + 15)) htmlParts.push("<hr>");
    }
    prevPageEndedEarly = lastBottom < bands.bottomPt - (bands.bottomPt - bands.topPt) * 0.3;

    // Lines -> paragraphs and lists.
    let para = null;
    let list = null;
    const flushPara = () => {
      if (!para) return;
      const mid = (para.x0 + para.x1) / 2;
      let align = "";
      if (Math.abs(mid - (L + R) / 2) < 8 && para.x0 - L > 20) align = "center";
      else if (Math.abs(para.x1 - R) < 4 && para.x0 - L > (R - L) * 0.4) align = "right";
      const style = align ? ` style="text-align:${align}"` : "";
      const allBold = para.runs.every((r) => r.bold);
      const heading = para.lines === 1 && allBold && para.size >= base * 1.12;
      const tag = heading ? (para.size >= base * 1.4 ? "h2" : "h3") : "p";
      const html = `<${tag}${style}>${runsHtml(heading ? para.runs.map((r) => ({ ...r, bold: false })) : para.runs)}</${tag}>`;
      if (para.bullet || para.number) {
        const type = para.bullet ? "ul" : "ol";
        if (list && (list.type !== type || Math.abs(list.x - para.x0) > 4)) flushList();
        if (!list) list = { type, x: para.x0, start: para.number ?? 1, items: [] };
        list.items.push(`<li><p>${runsHtml(para.runs)}</p></li>`);
      } else {
        flushList();
        htmlParts.push(html);
      }
      para = null;
    };
    const flushList = () => {
      if (list) htmlParts.push(list.type === "ul" ? `<ul>${list.items.join("")}</ul>` : `<ol${list.start > 1 ? ` start="${list.start}"` : ""}>${list.items.join("")}</ol>`);
      list = null;
    };

    for (const b of blocks) {
      if (b.kind !== "line") {
        flushPara();
        flushList();
        if (b.kind === "table") htmlParts.push(tableHtml(b.table));
        else {
          const w = Math.round(b.image.w * PX_PER_PT);
          const h = Math.round(b.image.h * PX_PER_PT);
          htmlParts.push(`<p><img src="data:image/png;base64,${b.image.png.toString("base64")}" width="${w}" height="${h}" alt=""></p>`);
        }
        continue;
      }
      const l = b.line;
      const isItem = para && (para.bullet || para.number);
      const continues =
        para &&
        !l.bullet &&
        !l.number &&
        l.baseline - para.lastBaseline <= Math.max(para.size, l.size) * 1.5 &&
        Math.abs(l.size - para.size) < 1 &&
        Math.abs(l.x0 - (isItem ? para.textX : para.lines === 1 ? para.x0 : para.contX)) <= 4;
      if (continues) {
        para.runs = joinRuns(para.runs, l.runs);
        para.lastBaseline = l.baseline;
        para.x1 = Math.max(para.x1, l.x1);
        para.lines += 1;
        para.contX = l.x0;
      } else {
        flushPara();
        // Bullets between numbered items (and vice versa) end the current list.
        if (!l.bullet && !l.number) flushList();
        para = { runs: l.runs, x0: l.x0, x1: l.x1, size: l.size, lastBaseline: l.baseline, lines: 1, bullet: l.bullet, number: l.number, textX: l.textX, contX: l.x0 };
      }
    }
    flushPara();
    flushList();
  });

  const crop = (band) => band && { png: cropPng(images, band.y0, band.y1), mm: Math.round(((band.y1 - band.y0) / SCALE) * PT_TO_MM * 10) / 10 };
  return {
    html: htmlParts.join(""),
    header: crop(bands.header),
    footer: crop(bands.footer),
    marginMm: Math.round(L * PT_TO_MM * 10) / 10,
    fontPt: base || 11,
  };
}

module.exports = { analysePdf };
