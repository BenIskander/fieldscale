import * as pdfjs from "pdfjs-dist";
import worker from "./pdf-worker.ts";
import type { PDFDocumentProxy, PDFDocumentLoadingTask, PDFPageProxy, RenderTask } from "pdfjs-dist";

pdfjs.GlobalWorkerOptions.workerSrc = worker;
type Point = { x: number; y: number };
const ns = "http://www.w3.org/2000/svg";

export class Viewer {
  page = 1;
  count = 0;
  width = 0;
  height = 0;
  zoom = 1;
  rotation = 0;
  pan = false;
  readonly overlay: SVGSVGElement;
  private paper: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private doc?: PDFDocumentProxy;
  private loading?: PDFDocumentLoadingTask;
  private pending?: PDFDocumentLoadingTask;
  private pdfPage?: PDFPageProxy;
  private task?: RenderTask;
  private pageId = 0;
  private renderId = 0;
  private transitionTask?: RenderTask;
  private offset: Point = { x: 0, y: 0 };
  private space = false;
  private drag?: { id: number; x: number; y: number; ox: number; oy: number; moved: boolean };
  private observer: ResizeObserver;

  constructor(
    private host: HTMLElement,
    private onPoint: (p: Point) => void,
    private onChange: () => void,
  ) {
    this.paper = document.createElement("div");
    Object.assign(this.paper.style, {
      position: "absolute",
      background: "#fff",
      boxShadow: "0 3px 16px #17202d26",
      transformOrigin: "center",
      display: "none",
      touchAction: "none",
    });
    this.canvas = document.createElement("canvas");
    this.canvas.setAttribute("role", "img");
    this.canvas.setAttribute("aria-label", "PDF drawing page");
    Object.assign(this.canvas.style, { display: "block", width: "100%", height: "100%" });
    this.overlay = document.createElementNS(ns, "svg");
    this.overlay.setAttribute("preserveAspectRatio", "none");
    Object.assign(this.overlay.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      overflow: "visible",
    });
    this.paper.append(this.canvas, this.overlay);
    host.append(this.paper);
    if (!host.hasAttribute("tabindex")) host.tabIndex = 0;
    host.style.touchAction = "none";
    host.addEventListener("wheel", this.wheel, { passive: false });
    host.addEventListener("pointerdown", this.down);
    host.addEventListener("pointermove", this.move);
    host.addEventListener("pointerup", this.up);
    host.addEventListener("pointercancel", this.cancel);
    window.addEventListener("keydown", (e) => {
      if (
        e.code === "Space" &&
        !/INPUT|TEXTAREA|BUTTON|SELECT/.test((e.target as HTMLElement)?.tagName ?? "") &&
        host.contains(document.activeElement)
      ) {
        this.space = true;
        e.preventDefault();
      }
    });
    window.addEventListener("keyup", (e) => {
      if (e.code === "Space") this.space = false;
    });
    window.addEventListener("blur", () => {
      this.space = false;
      this.drag = undefined;
    });
    this.observer = new ResizeObserver(() => {
      this.layout();
      this.scheduleRender();
    });
    this.observer.observe(host);
  }

  async open(bytes: Uint8Array, page = 1): Promise<void> {
    const id = ++this.pageId;
    this.transitionTask?.cancel();
    if (this.pending) void this.pending.destroy();
    const loading = pdfjs.getDocument({ data: new Uint8Array(bytes) });
    this.pending = loading;
    let next: PDFDocumentProxy | undefined;
    try {
      next = await loading.promise;
      const n = Math.max(1, Math.min(next.numPages, Math.trunc(page) || 1));
      const pg = await next.getPage(n);
      if (id !== this.pageId) {
        await loading.destroy();
        return;
      }
      const buffer = await this.stage(pg, id);
      if (!buffer || id !== this.pageId) {
        await loading.destroy();
        return;
      }
      const old = this.loading;
      this.invalidateRender();
      this.doc = next;
      this.loading = loading;
      if (this.pending === loading) this.pending = undefined;
      this.count = next.numPages;
      this.paint(buffer);
      this.setPage(pg, n);
      if (old) void old.destroy();
    } catch (error) {
      if (next !== this.doc) void loading.destroy();
      if (id === this.pageId) throw error;
    } finally {
      if (this.pending === loading) this.pending = undefined;
    }
  }

  async go(page: number): Promise<void> {
    if (!this.doc) return;
    const id = ++this.pageId;
    this.transitionTask?.cancel();
    if (this.pending) {
      void this.pending.destroy();
      this.pending = undefined;
    }
    const n = Math.max(1, Math.min(this.count, Math.trunc(page) || 1));
    try {
      const pg = await this.doc.getPage(n);
      if (id !== this.pageId) return;
      const buffer = await this.stage(pg, id);
      if (!buffer || id !== this.pageId) return;
      this.invalidateRender();
      this.paint(buffer);
      this.setPage(pg, n);
    } catch (error) {
      if (id === this.pageId) throw error;
    }
  }

  get pageProxy() {
    if (!this.pdfPage) throw Error("Open a sheet.");
    return this.pdfPage;
  }
  get transform(): string {
    return JSON.stringify(
      this.pdfPage ? [this.pdfPage.view, this.pdfPage.rotate, this.pdfPage.userUnit] : [],
    );
  }

  async sheetLabel(): Promise<string> {
    const pg = this.pdfPage;
    const fallback = "Page " + this.page;
    if (!pg) return fallback;
    try {
      const content = await pg.getTextContent();
      const labels = new Set<string>();
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const matches = item.str.toUpperCase().match(/\b[A-Z]{1,3}-\d{3}(?:\.\d+)?\b/g);
        for (const match of matches ?? []) labels.add(match);
      }
      return labels.size === 1 ? [...labels][0] : fallback;
    } catch {
      return fallback;
    }
  }

  private invalidateRender() {
    ++this.renderId;
    this.task?.cancel();
  }

  private paint(buffer: HTMLCanvasElement) {
    this.canvas.width = buffer.width;
    this.canvas.height = buffer.height;
    this.canvas.getContext("2d")!.drawImage(buffer, 0, 0);
  }

  private async stage(pg: PDFPageProxy, id: number): Promise<HTMLCanvasElement | undefined> {
    const v = pg.getViewport({ scale: 1 });
    const fit = Math.min(
      Math.max(1, this.host.clientWidth - 108) / v.width,
      Math.max(1, this.host.clientHeight - 108) / v.height,
    );
    const buffer = document.createElement("canvas");
    const viewport = pg.getViewport({
      scale: Math.min(fit * (window.devicePixelRatio || 1), 4096 / Math.max(v.width, v.height)),
    });
    buffer.width = Math.min(4096, Math.max(1, Math.ceil(viewport.width)));
    buffer.height = Math.min(4096, Math.max(1, Math.ceil(viewport.height)));
    const task = pg.render({ canvas: buffer, viewport });
    this.transitionTask = task;
    try {
      await task.promise;
      if (id === this.pageId) return buffer;
    } finally {
      if (this.transitionTask === task) this.transitionTask = undefined;
    }
  }

  private setPage(pg: PDFPageProxy, n: number) {
    this.pdfPage = pg;
    this.page = n;
    const v = pg.getViewport({ scale: 1 });
    this.width = v.width;
    this.height = v.height;
    this.zoom = 1;
    this.rotation = 0;
    this.offset = { x: 0, y: 0 };
    this.overlay.setAttribute("viewBox", `0 0 ${this.width} ${this.height}`);
    this.overlay.replaceChildren();
    this.paper.style.display = "block";
    this.layout();
    this.onChange();
  }

  private get scale() {
    if (!this.width || !this.height) return 1;
    const turned = this.rotation % 180 !== 0;
    const w = turned ? this.height : this.width;
    const h = turned ? this.width : this.height;
    return (
      Math.max(
        0.001,
        Math.min(Math.max(1, this.host.clientWidth - 108) / w, Math.max(1, this.host.clientHeight - 108) / h),
      ) * this.zoom
    );
  }

  private layout() {
    if (!this.width) return;
    const s = this.scale;
    Object.assign(this.paper.style, {
      width: `${this.width}px`,
      height: `${this.height}px`,
      left: `${this.host.clientWidth / 2 + this.offset.x}px`,
      top: `${this.host.clientHeight / 2 + this.offset.y}px`,
      transform: `translate(-50%, -50%) rotate(${this.rotation}deg) scale(${s})`,
    });
  }

  private scheduleRender() {
    if (this.pdfPage) void this.render().catch(() => {});
  }

  private async render() {
    if (!this.pdfPage) return;
    const id = ++this.renderId;
    this.task?.cancel();
    const ratio = Math.min(
      this.scale * (window.devicePixelRatio || 1),
      4096 / Math.max(this.width, this.height),
    );
    const viewport = this.pdfPage.getViewport({ scale: ratio });
    // Render offscreen so a cancelled render never clears the visible page.
    const buffer = document.createElement("canvas");
    buffer.width = Math.min(4096, Math.max(1, Math.ceil(viewport.width)));
    buffer.height = Math.min(4096, Math.max(1, Math.ceil(viewport.height)));
    const task = this.pdfPage.render({ canvas: buffer, viewport });
    this.task = task;
    try {
      await task.promise;
      if (id !== this.renderId) return;
      this.paint(buffer);
    } catch (error) {
      if (!(error instanceof Error && error.name === "RenderingCancelledException")) throw error;
    }
  }

  fit() {
    this.zoom = 1;
    this.offset = { x: 0, y: 0 };
    this.layout();
    this.scheduleRender();
    this.onChange();
  }

  rotate() {
    this.rotation = (this.rotation + 90) % 360;
    this.offset = { x: 0, y: 0 };
    this.layout();
    this.scheduleRender();
    this.onChange();
  }

  magnify(factor: number) {
    this.zoomAt(factor);
  }

  private zoomAt(factor: number, client?: Point) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    const old = this.zoom;
    this.zoom = Math.max(0.25, Math.min(12, old * factor));
    if (client) {
      const r = this.host.getBoundingClientRect();
      const x = client.x - r.left - this.host.clientWidth / 2;
      const y = client.y - r.top - this.host.clientHeight / 2;
      const k = this.zoom / old;
      this.offset.x = x - (x - this.offset.x) * k;
      this.offset.y = y - (y - this.offset.y) * k;
    }
    this.layout();
    this.scheduleRender();
    this.onChange();
  }

  point(event: MouseEvent): Point {
    const matrix = this.overlay.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: p.x, y: p.y };
  }

  private wheel = (e: WheelEvent) => {
    if (!this.width) return;
    e.preventDefault();
    this.zoomAt(Math.exp(-Math.max(-150, Math.min(150, e.deltaY)) * 0.002), { x: e.clientX, y: e.clientY });
  };
  private down = (e: PointerEvent) => {
    if (!this.width) return;
    this.host.focus({ preventScroll: true });
    if (this.pan || this.space || e.button === 1) {
      e.preventDefault();
      this.drag = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        ox: this.offset.x,
        oy: this.offset.y,
        moved: false,
      };
      this.host.setPointerCapture(e.pointerId);
      this.host.style.cursor = "grabbing";
      return;
    }
    if (e.button !== 0 || (e.target as Element).closest("[data-id]")) return;
    if (!this.paper.contains(e.target as Node)) return;
    const p = this.point(e);
    if (p.x >= 0 && p.y >= 0 && p.x <= this.width && p.y <= this.height) this.onPoint(p);
  };
  private move = (e: PointerEvent) => {
    if (!this.drag || this.drag.id !== e.pointerId) return;
    this.offset = { x: this.drag.ox + e.clientX - this.drag.x, y: this.drag.oy + e.clientY - this.drag.y };
    this.layout();
  };
  private up = (e: PointerEvent) => {
    if (!this.drag || this.drag.id !== e.pointerId) return;
    this.drag = undefined;
    this.host.style.cursor = "";
    if (this.host.hasPointerCapture(e.pointerId)) this.host.releasePointerCapture(e.pointerId);
    this.onChange();
  };
  private cancel = () => {
    this.drag = undefined;
    this.host.style.cursor = "";
  };
}
