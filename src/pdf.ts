import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { api } from "./api";
import { t } from "./i18n";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const PAGE_WIDTH = 2400;
const THUMB_WIDTH = 480;
const CHUNK = 3 * 1024 * 1024;

const toBlob = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(t("This browser cannot export WebP")))), "image/webp", quality),
  );

export async function countPages(file: File): Promise<number> {
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  const n = doc.numPages;
  await task.destroy();
  return n;
}

/**
 * Upload the original PDF (chunked), render every page to WebP in this browser
 * (so the server never runs a PDF renderer), upload pages + thumbnails, then finalize.
 */
export async function uploadVersion(
  file: File,
  versionId: string,
  onProgress: (label: string, done: number, total: number) => void,
): Promise<void> {
  const data = new Uint8Array(await file.arrayBuffer());
  const parts = Math.ceil(data.byteLength / CHUNK);
  for (let i = 0; i < parts; i++) {
    onProgress(t("Uploading the original file"), i, parts);
    await api.putBinary(`versions/${versionId}/pdf/${i}`, data.slice(i * CHUNK, (i + 1) * CHUNK).buffer, "application/octet-stream");
  }
  await api.completePdf(versionId, parts);

  const task = pdfjs.getDocument({ data: data.slice() });
  const doc = await task.promise;
  try {
    const canvas = document.createElement("canvas");
    const thumb = document.createElement("canvas");
    for (let n = 1; n <= doc.numPages; n++) {
      onProgress(t("Rendering and uploading pages"), n - 1, doc.numPages);
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: PAGE_WIDTH / base.width });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvasContext: canvas.getContext("2d")!, canvas, viewport }).promise;

      thumb.width = THUMB_WIDTH;
      thumb.height = Math.round((canvas.height * THUMB_WIDTH) / canvas.width);
      const tctx = thumb.getContext("2d")!;
      tctx.imageSmoothingQuality = "high";
      tctx.drawImage(canvas, 0, 0, thumb.width, thumb.height);

      await api.putBinary(`versions/${versionId}/pages/${n}`, await toBlob(canvas, 0.85), "image/webp");
      await api.putBinary(`versions/${versionId}/thumbs/${n}`, await toBlob(thumb, 0.8), "image/webp");
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  onProgress(t("Done"), 1, 1);
  await api.finalize(versionId);
}

/** Count visible slides in a single-file HTML deck (e.g. /html-deck `<section class="s">`). */
export async function countHtmlSlides(file: File): Promise<{ pages: number; title: string }> {
  const html = await file.text();
  const doc = new DOMParser().parseFromString(html, "text/html");
  const slides = doc.querySelectorAll("section.s:not([data-hidden])");
  const fallback = slides.length ? slides : doc.querySelectorAll("section[data-t]:not([data-hidden])");
  const pages = Math.max(1, Math.min(500, fallback.length || 1));
  const title = (doc.querySelector("title")?.textContent ?? "").trim().slice(0, 200);
  return { pages, title };
}

/** Render a crisp 16:9 cover thumbnail for an HTML deck so admin cards & data rooms have a preview. */
async function renderHtmlCoverThumb(title: string, pages: number): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 270;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#141413";
  ctx.fillRect(0, 0, 480, 270);
  ctx.strokeStyle = "#2b2a27";
  ctx.lineWidth = 1;
  ctx.strokeRect(14.5, 14.5, 451, 241);
  ctx.fillStyle = "#262522";
  ctx.fillRect(32, 34, 108, 22);
  ctx.fillStyle = "#d8d6ce";
  ctx.font = "600 11px system-ui, -apple-system, sans-serif";
  ctx.fillText("HTML DECK", 44, 49);
  ctx.fillStyle = "#f6f5f1";
  ctx.font = "600 22px system-ui, -apple-system, sans-serif";
  const words = (title || "HTML Presentation").slice(0, 56);
  const line1 = words.slice(0, 26);
  const line2 = words.length > 26 ? words.slice(26, 54) + (words.length > 54 ? "…" : "") : "";
  ctx.fillText(line1, 32, 128);
  if (line2) ctx.fillText(line2, 32, 158);
  ctx.fillStyle = "#9c9990";
  ctx.font = "500 13px system-ui, -apple-system, sans-serif";
  ctx.fillText(`${pages} ${pages === 1 ? "slide" : "slides"} · Interactive`, 32, 226);
  return toBlob(canvas, 0.85);
}

/** Upload a single-file HTML deck (chunked), generate a cover thumbnail, and finalize. */
export async function uploadHtmlVersion(
  file: File,
  versionId: string,
  title: string,
  pages: number,
  onProgress: (label: string, done: number, total: number) => void,
): Promise<void> {
  const data = new Uint8Array(await file.arrayBuffer());
  const parts = Math.max(1, Math.ceil(data.byteLength / CHUNK));
  for (let i = 0; i < parts; i++) {
    onProgress(t("Uploading the original file"), i, parts);
    await api.putBinary(`versions/${versionId}/pdf/${i}`, data.slice(i * CHUNK, (i + 1) * CHUNK).buffer, "application/octet-stream");
  }
  await api.completePdf(versionId, parts);
  try {
    const thumb = await renderHtmlCoverThumb(title, pages);
    await api.putBinary(`versions/${versionId}/thumbs/1`, thumb, "image/webp");
  } catch { /* cover thumbnail is best-effort */ }
  onProgress(t("Done"), 1, 1);
  await api.finalize(versionId);
}
