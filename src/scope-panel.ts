import { financialText } from "./quantity-safety.ts";
import { askText } from "./text-dialog.ts";
import { analyze, cite, type Note, type Citation } from "./scope-evidence.ts";
import { nativeNotes, recognize } from "./note-reader.ts";
import type { Session } from "./session.ts";
import { esc } from "./shell.ts";
import "./scope.css";
export function scopePanel(
  app: Session,
  paint: () => void,
  close: () => void,
  start: (c: Citation, reason: string, tool: string) => void,
) {
  const v = app.viewer,
    pg = v.pageProxy;
  const panel = document.createElement("div");
  panel.id = "scopePanel";
  panel.innerHTML = `<div class="heading"><h1>Scope review</h1><div class="grow"></div><button data-scope="close" aria-label="Close scope review">×</button></div>
 <small>${esc(app.sheet.label)} · Page ${v.page} only · ${v.count - 1} other pages skipped</small>
 <div class="actions"><button data-scope="pdf">Read PDF text</button><button data-scope="ocr">Run local OCR</button></div>
 <p id="scopeStatus" role="status"></p>
 <label>Start a manual takeoff<select id="scopeTool"><option value="count">Count</option><option value="polyline">Length</option><option value="area">Area</option><option value="volume">Volume</option></select></label>
 <div id="notes"></div><button data-scope="more" hidden>Show more</button>`;
  document.querySelector("aside")!.prepend(panel);
  const find = (q: string) => panel.querySelector<HTMLElement>(q)!;
  const status = (message: string) => {
    find("#scopeStatus").textContent = message;
  };
  const job = new AbortController();
  let source: Citation | undefined,
    rows: ReturnType<typeof analyze> = [],
    limit = 60,
    busy = false;
  function draw() {
    if (!source) return;
    const r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    for (const [key, value] of Object.entries({
      ...source.box,
      "data-citation": source.page,
      stroke: "#c36a00",
      "stroke-width": 2,
      "vector-effect": "non-scaling-stroke",
      fill: "#ffd15a",
      "fill-opacity": 0.33,
    }))
      r.setAttribute(key, String(value));
    v.overlay.append(r);
  }
  function render() {
    find("#notes").innerHTML = rows
      .slice(0, limit)
      .map(({ note, flags, blocked }, i) => {
        const link = cite(app.project, note);
        const kind = /\b(FIXTURES?|LIGHTS?|CONDUIT|LIGHTING)\b/i.test(note.text)
          ? "Electrical"
          : /\b(PIPE|PIPES|INSULATE|VALVES?|DUCTS?)\b/i.test(note.text)
            ? "Mechanical"
            : /\b(CLEARANCE|DETAIL|SCHEDULE)\b/i.test(note.text)
              ? "Coordination"
              : "Review";

        const previous = app.project.scope?.findLast((d) => d.citation.id === link.id);
        return `<article data-note="${i}" class="${source?.id === link.id ? "focused" : ""}">
 <button data-scope="cite">${note.source} · Page ${note.page} ↗</button>
 <small>Suggested review · ${kind}</small><p class="quote">${esc(note.text)}</p><small class="flags">${esc(flags.join(" · ") || "Check context")}</small>
 <div class="actions">${previous ? "<small>" + esc(previous.status) + "</small>" : ""}
 <button data-scope="trace" ${blocked || previous?.status === "traced" ? "disabled" : ""}>Trace</button>
 <button data-scope="dismiss" ${previous ? "disabled" : ""}>Dismiss</button></div></article>`;
      })
      .join("");
    find("[data-scope=more]").hidden = rows.length <= limit;
  }
  async function read(ocr: boolean) {
    if (busy || job.signal.aborted) return;
    busy = true;
    for (const b of panel.querySelectorAll<HTMLButtonElement>("[data-scope=pdf],[data-scope=ocr]"))
      b.disabled = true;
    source = undefined;
    paint();
    rows = [];
    limit = 60;
    render();
    status("Reading current page…");
    const timeout = window.setTimeout(() => {
      job.abort();
      status("Read timed out. Close and reopen Scope review to retry.");
    }, 90000);
    try {
      const notes: Note[] = ocr ? await recognize(pg, job.signal, status) : await nativeNotes(pg);
      if (job.signal.aborted) return;
      rows = analyze(notes.filter((n) => !financialText(n.text)));
      status(
        rows.length
          ? rows.length +
              " text fragments · Check full context, units and exceptions on the sheet. " +
              (ocr ? "OCR can misread dimensions." : "Scanned parts may need OCR.")
          : ocr
            ? "Unreadable scan or blank page. No scope inferred."
            : "No text on this page. Try local OCR.",
      );
      render();
    } catch (e) {
      if (!job.signal.aborted) status("Reading failed. No scope inferred. " + String(e));
    } finally {
      clearTimeout(timeout);
      busy = false;
      for (const b of panel.querySelectorAll<HTMLButtonElement>("[data-scope=pdf],[data-scope=ocr]"))
        b.disabled = false;
    }
  }
  panel.onclick = async (e) => {
    const button = (e.target as Element).closest<HTMLButtonElement>("[data-scope]");
    if (!button) return;
    const action = button.dataset.scope;
    if (action === "close") {
      close();
      return;
    }
    if (action === "pdf" || action === "ocr") {
      void read(action === "ocr");
      return;
    }
    if (action === "more") {
      limit += 60;
      render();
      return;
    }
    const index = Number(button.closest("article")?.dataset.note);
    const row = rows[index];
    if (!row) return;
    const c = cite(app.project, row.note);
    source = c;
    v.fit();
    paint();
    if (action === "cite") {
      render();
      return;
    }
    if (action === "dismiss") {
      app.change("Dismissed " + c.source + " note on page " + c.page, (_, p) => {
        p.scope ??= [];
        p.scope.push({ citation: c, status: "dismissed" });
      });
      render();
    }
    if (action === "trace" && !row.blocked) {
      const reason = row.conflict
        ? (await askText("Possible conflict. Record the resolution and authority before tracing."))?.trim()
        : "";
      if (row.conflict && !reason) return;
      if (
        confirm(
          "Verify the source on page " +
            c.page +
            ". Start manual measurement? No quantity will be inferred.\n" +
            c.text,
        )
      )
        start(c, reason ?? "", (find("#scopeTool") as HTMLSelectElement).value);
    }
  };
  void read(false);
  return {
    draw,
    dispose: () => {
      job.abort();
      panel.remove();
    },
  };
}
