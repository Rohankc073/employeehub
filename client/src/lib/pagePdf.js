// Turn a rendered element into a one-page A4 PDF. The page is drawn as an image, so
// colours and backgrounds always come out exactly as on screen, whatever the
// browser's print settings ("Background graphics" etc.).

const A4 = { w: 210, h: 297 };
const MARGIN = 10;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export async function elementToPdf(node) {
  const [{ toPng }, { jsPDF }] = await Promise.all([import("html-to-image"), import("jspdf")]);
  await document.fonts?.ready;
  const dataUrl = await toPng(node, {
    pixelRatio: 2.5,
    backgroundColor: "#ffffff",
    cacheBust: true,
    // Paper look: no card shadow or rounded corners.
    style: { boxShadow: "none", borderRadius: "0", borderWidth: "0", borderStyle: "none", margin: "0", maxWidth: "none" },
    filter: (el) => !el.dataset?.pdfHide,
  });
  const img = await loadImage(dataUrl);

  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const maxW = A4.w - MARGIN * 2;
  const maxH = A4.h - MARGIN * 2;
  let w = maxW;
  let h = (img.height / img.width) * w;
  if (h > maxH) {
    h = maxH;
    w = (img.width / img.height) * h;
  }
  pdf.addImage(dataUrl, "PNG", (A4.w - w) / 2, MARGIN, w, h, undefined, "FAST");
  return pdf;
}

/** Save the element as a PDF file. */
export async function downloadPdf(node, fileName) {
  const pdf = await elementToPdf(node);
  pdf.save(fileName);
}

/**
 * Open the element as a PDF in a new tab and bring up the print dialog there.
 * `win` must be opened synchronously in the click handler so pop-up blockers allow it.
 */
export async function printPdf(node, win) {
  const pdf = await elementToPdf(node);
  pdf.autoPrint();
  const url = pdf.output("bloburl");
  if (win && !win.closed) win.location.href = url;
  else window.open(url, "_blank");
}
