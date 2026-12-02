/**
 * Copy text to the clipboard. Returns true when it worked.
 *
 * navigator.clipboard only exists on HTTPS pages (and localhost). The office server runs on
 * plain HTTP, so fall back to selecting the text in a hidden textarea and using the older
 * "copy" command. The textarea goes inside `container` (e.g. the open sheet) because a modal
 * keeps focus inside itself, and text outside it can't be selected.
 */
export async function copyText(text, container) {
  if (window.isSecureContext && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to the older way
    }
  }

  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.setAttribute("aria-hidden", "true");
  Object.assign(area.style, { position: "fixed", top: "0", left: "0", width: "1px", height: "1px", padding: "0", border: "0", opacity: "0" });
  const host = container ?? document.body;
  const previous = document.activeElement;
  host.appendChild(area);
  area.focus();
  area.select();
  area.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  if (previous instanceof HTMLElement) previous.focus();
  return ok;
}
