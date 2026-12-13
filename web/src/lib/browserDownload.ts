// Start a same-origin download from a click handler.
// Fetching the whole file first, then clicking a blob link, runs after the
// browser has dropped the click. Chrome then ignores the save, so nothing
// is downloaded. A real link lets the browser show the download immediately.
export function browserDownload(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => a.remove(), 1500);
}
