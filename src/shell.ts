import {
  createIcons,
  MousePointer2,
  Hand,
  Ruler,
  CheckCheck,
  Spline,
  SquareDashed,
  Hexagon,
  Box,
  CircleDot,
  Undo2,
  Redo2,
  FolderOpen,
  History,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Maximize,
  RotateCw,
  X,
  Save,
  Download,
  Layers,
  ScanSearch,
  TextSearch,
  Trash2,
  PanelRight,
} from "lucide";
const icons = {
  MousePointer2,
  Hand,
  Ruler,
  CheckCheck,
  Spline,
  SquareDashed,
  Hexagon,
  Box,
  CircleDot,
  Undo2,
  Redo2,
  FolderOpen,
  History,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Maximize,
  RotateCw,
  X,
  Save,
  Download,
  Layers,
  ScanSearch,
  TextSearch,
  Trash2,
  PanelRight,
};
export const refreshIcons = () =>
  createIcons({ icons, attrs: { width: 17, height: 17, "stroke-width": 1.8 } });
export const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: unknown) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export const icon = (name: string) => '<i data-lucide="' + name + '"></i>';
export const button = (id: string, symbol: string, title: string, show = false) =>
  '<button type="button" id="' +
  id +
  '" title="' +
  title +
  '" aria-label="' +
  title +
  '">' +
  icon(symbol) +
  (show ? "<span>" + title + "</span>" : "") +
  "</button>";
const tools = [
  ["select", "mouse-pointer-2", "Select"],
  ["pan", "hand", "Pan"],
  ["calibrate", "ruler", "Calibrate"],
  ["verify", "check-check", "Verify"],
  ["region", "square-dashed", "Region"],
  ["polyline", "spline", "Length"],
  ["area", "hexagon", "Area"],
  ["volume", "box", "Volume"],
  ["count", "circle-dot", "Count"],
  ["search", "scan-search", "Find symbols"],
  ["scope", "text-search", "Scope"],
];
export function shell() {
  el("app").innerHTML = `
 <header><div class="word"><b class="logo"><i></i></b>Fieldscale</div><span class="divider"></span>
 <div id="filename"></div><div class="grow"></div><span id="saved" role="status">Local session</span>
 ${button("backups", "history", "Recovery", true)}${button("backup", "save", "Save backup")}${button("open", "folder-open", "Open", true)}${button("saveProject", "download", "Save project")}<button id="showEstimate">Quantities</button>
 <input type="file" id="file" accept=".fieldscale,.pdf,application/pdf" hidden></header>
 <nav>${tools.map(([tool, symbol, name], i) => ([2, 5].includes(i) ? '<span class="divider"></span>' : "") + '<button data-tool="' + tool + '" title="' + name + '" aria-label="' + name + '">' + icon(symbol) + "<span>" + name + "</span></button>").join("")}
 <div class="grow"></div>${button("revision", "layers", "Review revision", true)}<input type="file" id="previous" accept=".fieldscale" hidden>${button("undo", "undo-2", "Undo")}${button("redo", "redo-2", "Redo")}${button("panel", "panel-right", "Toggle takeoffs")}</nav>
 <main><section><div id="stage" tabindex="0" aria-label="Drawing workspace"></div>
 <div class="sheet floating">${button("prev", "chevron-left", "Previous sheet")}<select id="sheet" aria-label="Sheet"></select>${button("next", "chevron-right", "Next sheet")}</div>
 <div class="view floating">${button("zoomOut", "zoom-out", "Zoom out")}<output id="zoom"></output>${button("zoomIn", "zoom-in", "Zoom in")}<span class="divider"></span>${button("fit", "maximize", "Fit page")}${button("rotate", "rotate-cw", "Rotate clockwise")}</div>
 <div id="action" class="floating" hidden><span id="hint"></span><button id="finish">Finish</button>${button("cancel", "x", "Cancel")}</div>
 <div id="notice" role="alert" hidden></div></section>
 <aside><div class="heading"><h1>Takeoffs</h1><span id="total"></span><div class="grow"></div>${button("audit", "history", "Change history")}</div>
 <div id="scale"></div><div id="rows"></div><div id="details"></div></aside></main>
 <footer><button hidden id="resume"></button><span id="foot"></span><span class="grow"></span><span>Scroll to zoom &nbsp; · &nbsp; Space to pan &nbsp; · &nbsp; Esc to cancel</span></footer>
 <dialog id="dialog"><form id="form"><h2 id="title"></h2><div id="fields"></div><p id="error" role="alert"></p><div class="actions"><button type="button" id="close">Cancel</button><button id="confirm" class="primary">Apply</button></div></form></dialog>`;
  refreshIcons();
}
export function dialog(title: string, fields: string, apply: () => void | Promise<void>, label = "Apply") {
  el("title").textContent = title;
  el("fields").innerHTML = fields;
  el("confirm").textContent = label;
  el("error").textContent = "";
  el("close").onclick = () => el<HTMLDialogElement>("dialog").close();
  el<HTMLFormElement>("form").onsubmit = async (e) => {
    e.preventDefault();
    const ok = el<HTMLButtonElement>("confirm");
    ok.disabled = true;
    try {
      await apply();
      el<HTMLDialogElement>("dialog").close();
    } catch (error) {
      el("error").textContent = (error as Error).message;
    } finally {
      ok.disabled = false;
    }
  };
  el<HTMLDialogElement>("dialog").showModal();
}
export const input = (label: string, id: string, value: string | number = "", placeholder = "") =>
  `<label>${label}<input id="${id}" value="${esc(value)}" placeholder="${esc(placeholder)}" required autocomplete="off"></label>`;
export const val = (id: string) => el<HTMLInputElement>(id).value.trim();
