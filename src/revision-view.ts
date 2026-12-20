import * as pdfjs from "pdfjs-dist";
import "./revision-view.css";
import { compare, register, type Registration } from "./registration.ts";
import "./viewer.ts";
import type { Point } from "./takeoff-types.ts";

type Paper = { canvas: HTMLCanvasElement; width: number; height: number };

async function renderPaper(doc: pdfjs.PDFDocumentProxy, page: number): Promise<Paper> {
  const pg = await doc.getPage(page);
  const base = pg.getViewport({ scale: 1 });
  const viewport = pg.getViewport({ scale: Math.min(1.5, 1400 / Math.max(base.width, base.height)) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await pg.render({ canvas, viewport }).promise;
  return { canvas, width: base.width, height: base.height };
}

/** Align corresponding upright paper points. The third pair independently checks the fit. */
export async function alignSheets(
  oldBytes: Uint8Array,
  newBytes: Uint8Array,
  oldPage: number,
  newPage: number,
): Promise<Registration | null> {
  const dialog = document.createElement("dialog");
  dialog.className = "fs-align";
  dialog.innerHTML = `<div class="fs-align-head"><h2>Align sheets</h2>
    <p>Pick three corresponding landmarks on each sheet. Spread them across the drawing.</p></div>
    <div class="fs-align-pages">
      <section><h3>Previous sheet</h3><div class="fs-align-scroll"><div class="fs-align-paper" data-side="old"></div></div><p data-progress="old"></p></section>
      <section><h3>Incoming sheet</h3><div class="fs-align-scroll"><div class="fs-align-paper" data-side="new"></div></div><p data-progress="new"></p></section>
    </div>
    <div class="fs-align-controls"><label>Zoom <input data-zoom type="range" min="1" max="4" step=".25" value="1"></label><label>Comparison <select data-mode>
      <option value="blend">Blend</option><option value="changes">Colored changes</option><option value="original">Previous only</option>
    </select></label><label>Opacity <input data-opacity type="range" min="0" max="100" value="50"></label></div>
    <div class="fs-align-preview" hidden></div>
    <p class="fs-align-status" role="status">Loading sheets…</p>
    <div class="fs-align-actions"><button type="button" data-reset disabled>Reset points</button>
      <button type="button" data-cancel>Cancel</button><button type="button" data-accept disabled>Confirm alignment</button></div>`;
  document.body.append(dialog);
  const find = <T extends Element>(selector: string) => dialog.querySelector<T>(selector)!;
  const status = find<HTMLElement>(".fs-align-status");
  const accept = find<HTMLButtonElement>("[data-accept]");
  const reset = find<HTMLButtonElement>("[data-reset]");
  const mode = find<HTMLSelectElement>("[data-mode]");
  const opacity = find<HTMLInputElement>("[data-opacity]");
  const zoom = find<HTMLInputElement>("[data-zoom]");
  const preview = find<HTMLElement>(".fs-align-preview");
  const points: Record<"old" | "new", Point[]> = { old: [], new: [] };
  const papers: Partial<Record<"old" | "new", Paper>> = {};
  let matrix: Registration | null = null;
  let candidate: Registration | null = null;
  let closed = false;
  function sizePapers() {
    for (const side of ["old", "new"] as const) {
      const paper = papers[side];
      if (!paper) continue;
      const wrapper = find<HTMLElement>('[data-side="' + side + '"]');
      const available = wrapper.parentElement!.clientWidth;
      const fit = Math.min(available, (window.innerHeight * 0.35 * paper.width) / paper.height);
      wrapper.style.width = fit * Number(zoom.value) + "px";
    }
  }
  const resize = new ResizeObserver(sizePapers);
  zoom.oninput = sizePapers;
  const tasks = [
    pdfjs.getDocument({ data: new Uint8Array(oldBytes) }),
    pdfjs.getDocument({ data: new Uint8Array(newBytes) }),
  ];
  function update() {
    matrix = null;
    candidate = null;
    accept.disabled = true;
    preview.hidden = true;
    reset.disabled = !points.old.length && !points.new.length;
    for (const side of ["old", "new"] as const) {
      const paper = find<HTMLElement>('[data-side="' + side + '"]');
      paper.querySelectorAll(".fs-align-mark").forEach((mark) => {
        mark.remove();
      });
      points[side].forEach((p, i) => {
        const mark = document.createElement("span");
        mark.className = "fs-align-mark";
        mark.textContent = String(i + 1);
        mark.style.left = (100 * p.x) / papers[side]!.width + "%";
        mark.style.top = (100 * p.y) / papers[side]!.height + "%";
        paper.append(mark);
      });
      find<HTMLElement>('[data-progress="' + side + '"]').textContent =
        points[side].length + " of 3 landmarks";
    }
    if (points.old.length !== 3 || points.new.length !== 3) {
      status.textContent = "Choose matching landmarks in the same order on both sheets.";
      return;
    }
    try {
      const result = register(points.old, points.new);
      candidate = result;
      status.textContent =
        "Third landmark error: " +
        result.error.toFixed(2) +
        " pt. Maximum 2 pt. " +
        (result.pass ? "Alignment verified." : "Reset and choose more precise landmarks.");
      if (result.pass) {
        matrix = result;
        accept.disabled = false;
      }
      showPreview(result);
    } catch (error) {
      status.textContent = (error as Error).message + " Reset points to try again.";
    }
  }
  function showPreview(result: Registration) {
    if (!papers.old || !papers.new) return;
    const canvas = compare(
      papers.old.canvas,
      papers.new.canvas,
      papers.old.width,
      papers.new.width,
      result,
      mode.value as "blend" | "changes" | "original",
      Number(opacity.value) / 100,
    );
    preview.replaceChildren(canvas);
    preview.hidden = false;
  }
  for (const side of ["old", "new"] as const) {
    find<HTMLElement>('[data-side="' + side + '"]').addEventListener("click", (event) => {
      const paper = papers[side];
      if (!paper || points[side].length >= 3) return;
      const rect = paper.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = (event.clientX - rect.left) / rect.width;
      const y = (event.clientY - rect.top) / rect.height;
      if (x < 0 || y < 0 || x > 1 || y > 1) return;
      points[side].push({ x: x * paper.width, y: y * paper.height });
      update();
    });
  }
  reset.onclick = () => {
    points.old = [];
    points.new = [];
    update();
  };
  mode.onchange = opacity.oninput = () => {
    if (candidate) showPreview(candidate);
  };
  return new Promise((resolve) => {
    const finish = (value: Registration | null) => {
      if (closed) return;
      closed = true;
      dialog.close();
      dialog.remove();
      resize.disconnect();
      tasks.forEach((task) => {
        void task.destroy().catch(() => {});
      });
      resolve(value);
    };
    find<HTMLButtonElement>("[data-cancel]").onclick = () => finish(null);
    accept.onclick = () => {
      if (matrix?.pass) finish(matrix);
    };
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish(null);
    });
    dialog.showModal();
    resize.observe(dialog);
    void (async () => {
      try {
        const docs = await Promise.all(tasks.map((task) => task.promise));
        const rendered = await Promise.all([renderPaper(docs[0], oldPage), renderPaper(docs[1], newPage)]);
        if (closed) return;
        for (const [i, side] of (["old", "new"] as const).entries()) {
          papers[side] = rendered[i];
          find<HTMLElement>('[data-side="' + side + '"]').append(rendered[i].canvas);
        }
        sizePapers();
        update();
      } catch {
        if (!closed) status.textContent = "Unable to render these sheets. Cancel and check the PDF pages.";
      }
    })();
  });
}
