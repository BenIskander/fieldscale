import { GlobalWorkerOptions, getDocument, type PDFPageProxy } from "pdfjs-dist";
import pdfWorker from "./pdf-worker.ts";
import MatchWorker from "./match-worker.ts?worker&inline";
import { mergeHits, tiles } from "./tiles.ts";
import { validateNeedle } from "./symbol-match.ts";
import type { Ink, Match, MatchSettings, Region } from "./symbol-types.ts";
GlobalWorkerOptions.workerSrc = pdfWorker;
export type ScanOptions = MatchSettings & {
  page: number;
  region: Region;
  first: number;
  last: number;
  ppi: number;
};
export type Result = { page: number; hits: Match[]; tiles: number };
export type Progress = { page: number; tile: number; tiles: number; percent: number };
async function raster(page: PDFPageProxy, region: Region, scale: number, signal: AbortSignal): Promise<Ink> {
  signal.throwIfAborted();
  const { width, height, x, y } = region;
  if (
    ![width, height, x, y].every(Number.isSafeInteger) ||
    width < 1 ||
    height < 1 ||
    width * height > 6_000_000 ||
    x < 0 ||
    y < 0
  )
    throw Error("Invalid or oversized search tile.");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const task = page.render({
    canvas,
    viewport: page.getViewport({ scale }),
    transform: [1, 0, 0, 1, -x, -y],
  });
  const cancel = () => task.cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    await task.promise;
    signal.throwIfAborted();
    const { data } = ctx.getImageData(0, 0, width, height);
    const pixels = new Uint8Array(width * height);
    for (let i = 0, j = 0; i < pixels.length; i++, j += 4)
      pixels[i] = 255 - ((54 * data[j] + 183 * data[j + 1] + 19 * data[j + 2]) >> 8);
    return { width, height, pixels };
  } finally {
    signal.removeEventListener("abort", cancel);
    canvas.width = canvas.height = 0;
  }
}
function run(
  worker: Worker,
  needle: Ink,
  tile: Ink,
  settings: MatchSettings,
  signal: AbortSignal,
): Promise<Match[]> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const watchdog = window.setTimeout(() => {
      cleanup();
      reject(Error("Search tile timed out. Narrow the settings."));
    }, 45000);
    const cancel = () => {
      cleanup();
      reject(signal.reason);
    };
    signal.addEventListener("abort", cancel, { once: true });
    function cleanup() {
      clearTimeout(watchdog);
      signal.removeEventListener("abort", cancel);
      worker.onmessage = null;
      worker.onerror = null;
    }
    worker.onmessage = ({ data }) => {
      cleanup();
      if (data.error) reject(Error(data.error));
      else resolve(data.hits);
    };
    worker.onerror = (event) => {
      cleanup();
      reject(Error(event.message || "Symbol analysis worker failed."));
    };
    worker.postMessage({ needle, tile, settings }, [tile.pixels.buffer]);
  });
}
export async function scan(
  bytes: Uint8Array,
  options: ScanOptions,
  signal: AbortSignal,
  progress: (p: Progress) => void,
) {
  signal.throwIfAborted();
  const { page, region, first, last, ppi, angles, threshold, scales } = options;
  const settings = { angles, threshold, scales };
  if (
    ![page, first, last, ppi].every(Number.isSafeInteger) ||
    page < 1 ||
    first < 1 ||
    last < first ||
    ppi < 72 ||
    ppi > 200
  )
    throw Error("Check the page range and resolution.");
  const scale = ppi / 72;
  const selected = {
    x: Math.round(region.x * scale),
    y: Math.round(region.y * scale),
    width: Math.round(region.width * scale),
    height: Math.round(region.height * scale),
  };
  if (selected.width > 128 || selected.height > 128) throw Error("Box one symbol up to 128 pixels per side.");
  let engine: Worker | undefined;
  const task = getDocument({ data: new Uint8Array(bytes) });
  const cancel = () => {
    engine?.terminate();
    void task.destroy().catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  const results: Result[] = [];
  let current = page,
    at = 0;
  try {
    const doc = await task.promise;
    if (page > doc.numPages || last > doc.numPages) throw Error("Missing sheet.");
    const ref = await doc.getPage(page);
    const v = ref.getViewport({ scale });
    if (
      selected.x + selected.width > Math.ceil(v.width) ||
      selected.y + selected.height > Math.ceil(v.height)
    )
      throw Error("Select a box inside the sheet.");
    const needle = await raster(ref, selected, scale, signal);
    validateNeedle(needle);
    ref.cleanup();
    for (current = first; current <= last; current++) {
      signal.throwIfAborted();
      at = 0;
      const pg = await doc.getPage(current);
      const vp = pg.getViewport({ scale });
      const parts = tiles(Math.ceil(vp.width), Math.ceil(vp.height), needle, settings);
      const hits: Match[] = [];
      const status = () =>
        progress({
          page: current,
          tile: at,
          tiles: parts.length,
          percent: Math.floor((100 * (current - first + at / parts.length)) / (last - first + 1)),
        });
      status();
      for (const part of parts) {
        const tile = await raster(pg, part, scale, signal);
        engine ??= new MatchWorker();
        const local = await run(engine, needle, tile, settings, signal);
        for (const h of local) hits.push({ ...h, x: h.x + part.x, y: h.y + part.y });
        if (hits.length > 20000) throw Error("Too many candidates. Narrow the scope.");
        at++;
        status();
      }
      pg.cleanup();
      results.push({
        page: current,
        tiles: parts.length,
        hits: mergeHits(hits).map((h) => ({
          ...h,
          x: h.x / scale,
          y: h.y / scale,
          width: h.width / scale,
          height: h.height / scale,
        })),
      });
    }
    signal.throwIfAborted();
    return results;
  } catch (e) {
    signal.throwIfAborted();
    throw Error(
      "Search incomplete on page " +
        current +
        " after " +
        at +
        " tiles. No results committed. " +
        (e as Error).message,
    );
  } finally {
    signal.removeEventListener("abort", cancel);
    engine?.terminate();
    if (!signal.aborted) await task.destroy();
  }
}
