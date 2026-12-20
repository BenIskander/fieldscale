import { Util, type PDFPageProxy } from "pdfjs-dist";
import { createWorker, OEM, PSM } from "tesseract.js";
import type { Note } from "./scope-evidence.ts";

export async function nativeNotes(page: PDFPageProxy) {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent({ disableNormalization: true });
  const notes: Note[] = [];
  for (const item of content.items) {
    if (!("str" in item) || !item.str.trim()) continue;
    const [a, b, c, d, x, y] = Util.transform(viewport.transform, item.transform);
    const size = Math.hypot(a, b) || 1;
    const width = item.width * page.userUnit;
    const dx = (width * a) / size,
      dy = (width * b) / size;
    const xx = [x, x + c, x + dx, x + dx + c],
      yy = [y, y + d, y + dy, y + dy + d];
    const left = Math.max(0, Math.min(...xx) - 2),
      top = Math.max(0, Math.min(...yy) - 2);
    const right = Math.min(viewport.width, Math.max(...xx) + 2),
      bottom = Math.min(viewport.height, Math.max(...yy) + 2);
    if (right <= left || bottom <= top) continue;
    notes.push({
      page: page.pageNumber,
      text: item.str.trim(),
      source: "PDF",
      box: { x: left, y: top, width: right - left, height: bottom - top },
    });
  }
  return notes;
}

export async function recognize(page: PDFPageProxy, signal: AbortSignal, status: (text: string) => void) {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(
    2,
    Math.sqrt(5_900_000 / (base.width * base.height)),
    4096 / Math.max(base.width, base.height),
  );
  const view = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(view.width);
  canvas.height = Math.floor(view.height);
  const task = page.render({ canvas, viewport: view });
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  const cancel = () => {
    task.cancel();
    void worker?.terminate();
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    await task.promise;
    signal.throwIfAborted();
    const url = location.origin + "/ocr/";
    status("Loading the local English OCR engine…");
    worker = await createWorker("eng", OEM.LSTM_ONLY, {
      workerPath: url + "worker.min.js",
      workerBlobURL: false,
      corePath: url + "core.wasm.js",
      langPath: url.slice(0, -1),
      cacheMethod: "none",
      gzip: true,
      errorHandler: () => {},
      logger: (m) => {
        if (!signal.aborted && m.status === "recognizing text")
          status("Reading text locally · " + Math.round(m.progress * 100) + "%");
      },
    });
    signal.throwIfAborted();
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
    const canceled = new Promise<never>((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
    );
    signal.throwIfAborted();
    const { data } = await Promise.race([
      worker.recognize(canvas, {}, { text: true, blocks: true }),
      canceled,
    ]);
    const notes: Note[] = [];
    for (const block of data.blocks ?? [])
      for (const p of block.paragraphs)
        for (const l of p.lines) {
          const { x0, y0, x1, y1 } = l.bbox;
          if (!l.text.trim() || x1 <= x0 || y1 <= y0) continue;
          notes.push({
            page: page.pageNumber,
            source: "OCR",
            text: l.text.trim(),
            confidence: l.confidence,
            box: { x: x0 / scale, y: y0 / scale, width: (x1 - x0) / scale, height: (y1 - y0) / scale },
          });
        }
    return notes;
  } finally {
    signal.removeEventListener("abort", cancel);
    if (worker) await worker.terminate();
    canvas.width = canvas.height = 0;
  }
}
