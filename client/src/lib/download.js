// Download a file from the API (signed-in cookie is sent) and save it under the server's name.
// Used for files that take a moment to make, so the button can show it's working and errors
// appear as a message instead of a blank error page.

/** The file name from a Content-Disposition header (UTF-8 form first). */
function fileNameFrom(header, fallback) {
  const utf = /filename\*=UTF-8''([^;]+)/i.exec(header || "");
  if (utf) {
    try {
      return decodeURIComponent(utf[1]);
    } catch {
      /* fall through */
    }
  }
  return /filename="([^"]+)"/i.exec(header || "")?.[1] || fallback;
}

export async function downloadFile(path, fallbackName) {
  const res = await fetch(`/api${path}`, { credentials: "same-origin" });
  if (!res.ok) {
    let message = "The file couldn't be made. Please try again.";
    try {
      message = (await res.json())?.error?.message || message;
    } catch {
      /* not JSON */
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileNameFrom(res.headers.get("content-disposition"), fallbackName);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
