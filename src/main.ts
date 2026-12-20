import {restoreQuantities} from "./quantity-safety.ts";
import "@fontsource-variable/inter";
import "./style.css";
import { scopePanel } from "./scope-panel.ts";
import type { Citation } from "./scope-evidence.ts";
import { search } from "./search.ts";
import { Viewer } from "./viewer.ts";
import { el, esc, icon, input, shell, dialog, refreshIcons, val } from "./shell.ts";
import {
  binding,
  distance,
  evidence,
  scaleFor,
  validate,
  seed,
  trace,
  verification,
  type Pair,
  type Reference,
  type Project,
} from "./project.ts";
import { factor, fmt, inspector, pair, rows } from "./inspector.ts";
import { showEstimate, download } from "./estimate-view.ts";
import { pack, unpack } from "./archive.ts";
import { Session, recovery, fingerprint } from "./session.ts";
import { draw } from "./overlay.ts";
import { parseLength } from "./dimension.ts";
import { duplicate } from "./duplicates.ts";
import type { Point, Unit, Item } from "./takeoff-types.ts";
shell();
let tool = "select",
  selected = "",
  draft: Point[] = [],
  busy = false;
let scope: ReturnType<typeof scopePanel> | undefined;
let citing: { citation: Citation; reason: string } | undefined;
let finder: ReturnType<typeof search> | undefined;
let timer = 0;
let sampleHash = "";
const viewer = new Viewer(
  el("stage"),
  (p) => attempt(() => pick(p)),
  () => {
    el("zoom").textContent = Math.round(viewer.zoom * 100) + "%";
  },
);
const app = new Session(viewer, (text) => {
  el("saved").textContent = text;
});
const sheet = () => app.sheet;
const current = (s = sheet()) => s.items.find((t) => t.id === selected);
const disable = (id: string, disabled: boolean) => {
  el<HTMLButtonElement>(id).disabled = disabled;
};
function notice(text: string) {
  clearTimeout(timer);
  el("notice").textContent = text;
  el("notice").hidden = false;
  timer = window.setTimeout(() => (el("notice").hidden = true), 5000);
}
async function attempt(fn: () => unknown) {
  try {
    await fn();
  } catch (e) {
    notice((e as Error).message);
  }
}
function click(id: string, fn: () => unknown) {
  el(id).onclick = () => {
    if (
      (scope || finder || citing) &&
      ["showEstimate", "undo", "redo", "audit", "backups", "panel", "revision", "open"].includes(id)
    )
      choose("select");
    return attempt(fn);
  };
}
function paint() {
  draw(viewer.overlay, sheet(), selected, tool, draft);
  finder?.draw();
  scope?.draw();
}
function update() {
  const s = sheet();
  const scale = s.scale;
  const verify = scale && verification(scale);
  el("filename").textContent = app.project.label;
  document.title = app.project.label + " | Fieldscale" + (window.fieldscale ? " | Validation build" : "");
  if (window.fieldscale)
    el("filename").title = "Local validation build. Verify all quantities independently.";
  if (app.dirty || app.project.hash !== sampleHash || app.project.events.length) el("resume").hidden = true;
  el("sheet").innerHTML = Array.from(
    { length: viewer.count },
    (_, i) =>
      '<option value="' +
      (i + 1) +
      '">' +
      esc(app.project.sheets[i + 1]?.label ?? "Page " + (i + 1)) +
      " · " +
      (i + 1) +
      " / " +
      viewer.count +
      "</option>",
  ).join("");
  el<HTMLSelectElement>("sheet").value = String(viewer.page);
  el("scale").innerHTML =
    '<button id="inspectScale" class="' +
    (verify?.pass ? "" : "warn") +
    '">' +
    icon("ruler") +
    (scale
      ? "1 : " +
        fmt(scale.ratio) +
        " · " +
        (verify?.pass
          ? "Scale checked"
          : verify
            ? "Failed check · " + fmt(verify.percent) + "%"
            : "Check required")
      : "Set drawing scale") +
    "</button>";
  click("inspectScale", () => (scale || s.zones.length ? scaleInfo() : choose("calibrate")));
  el("total").textContent = String(s.items.length) + (s.items.length === 1 ? " trace" : " traces");
  el("rows").innerHTML = rows(s, selected);
  el("details").innerHTML = inspector(s, current());
  const source = selected ? app.project.scope?.find((d) => d.trace === selected) : undefined;
  if (source) {
    const c = source.citation;
    const cite = document.createElement("button");
    cite.id = "showSourceNote";
    cite.textContent = "Show " + c.source + " evidence on page " + c.page;
    const quote = document.createElement("p");
    quote.textContent = c.text + (source.reason ? " / " + source.reason : "");
    cite.onclick = () => {
      viewer.fit();
      const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      paint();
      for (const [k, v] of Object.entries({
        ...c.box,
        "data-citation": c.page,
        stroke: "#a35510",
        fill: "#ffc530",
        "fill-opacity": 0.36,
        "stroke-width": 2,
      }))
        rect.setAttribute(k, String(v));
      viewer.overlay.append(rect);
    };
    el("details").append(cite, quote);
  }
  el("foot").textContent =
    s.label +
    "   /   " +
    app.project.revision +
    "   ·   " +
    (s.zones.length
      ? s.zones.length + " calibrated regions"
      : "Paper " + fmt(s.width / 72) + " × " + fmt(s.height / 72) + " in");
  disable("prev", viewer.page === 1);
  disable("next", viewer.page === viewer.count);
  disable("undo", !app.undo.length);
  disable("redo", !app.redo.length);
  if (current()) {
    click("applyEdit", edit);
    click("fork", () =>
      dialog(
        "Fork measurement",
        "<p>Independent geometry will no longer follow edits here. For shared geometry, add a quantity line instead.</p>" +
          input("Distinct scope", "forkName") +
          input("Reason for independent work", "forkWhy"),
        () => {
          const original = current()!;
          const copy = structuredClone(original);
          copy.id = crypto.randomUUID();
          copy.name = val("forkName");
          copy.reason = val("forkWhy");
          if (!copy.reason || copy.name.toLowerCase() === original.name.toLowerCase())
            throw Error("Enter a different scope and a reason.");
          app.change(
            "Forked " + original.id + " as " + copy.id + " / " + copy.name + " / " + copy.reason,
            (s) => s.items.push(copy),
          );
          select(copy.id);
        },
        "Fork trace",
      ),
    );
    click("remove", () =>
      dialog(
        "Delete trace?",
        "<p>All linked quantities for " +
          esc(current()?.name) +
          " will be removed.</p>" +
          (app.project.book?.lines
            .filter((x) => x.trace === selected)
            .map((x) => "<p>Remove quantity line: " + esc(x.name) + "</p>")
            .join("") ?? ""),
        () => {
          app.change("Deleted " + current()?.name, (s, p) => {
            if (p.book) p.book.lines = p.book.lines.filter((l) => l.trace !== selected);
            for (const r of p.reviews ?? [])
              if (r.replacement === selected) {
                delete r.replacement;
                r.choice = "retrace";
              }
            for (const d of p.scope ?? [])
              if (d.trace === selected) {
                delete d.trace;
                d.status = "retired";
              }
            s.items = s.items.filter((x) => x.id !== selected);
          });
          selected = "";
          choose("select");
        },
        "Delete",
      ),
    );
    if (el("cut")) click("cut", () => choose("cut"));
    el("details")
      .querySelectorAll<HTMLButtonElement>("[data-cut]")
      .forEach((b) => {
        b.onclick = () =>
          attempt(() => {
            app.change("Opening removed", (s) => {
              current(s)!.holes.splice(Number(b.dataset.cut), 1);
            });
            update();
          });
      });
  }
  refreshIcons();
  paint();
}
function edit() {
  const t = current()!;
  app.change("Edited " + t.name, (s) => {
    const x = current(s)!;
    x.name = val("name");
    if (!x.name) throw Error("Provide a name.");
    if (el("depth")) {
      if (val("depth") !== el<HTMLInputElement>("depth").defaultValue)
        x.depth = val("depth") === "0" && x.kind === "area" ? 0 : parseLength(val("depth"), x.unit);
      if (!val("doors")) throw Error("Enter a deduction or zero.");
      x.doors = Number(val("doors"));
      x.holes.forEach((h, i) => {
        const key = "openingWidth" + (i || "");
        if (!el(key) || val(key) === el<HTMLInputElement>(key).defaultValue) return;
        const width = Number(val(key)) / factor(s, x);
        if (!(width > 0)) throw Error("Use a positive width.");
        const center = (h[0].x + h[1].x) / 2;
        h[0].x = h[3].x = center - width / 2;
        h[1].x = h[2].x = center + width / 2;
      });
    }
  });
  update();
}
function scaleInfo() {
  const s = sheet();
  choose("evidence");
  const entries = [{ name: "Sheet", scale: s.scale }, ...s.zones];
  const html = entries
    .map(({ name, scale: e }, i) => {
      if (!e) return "";
      const check = verification(e);
      const coords = (r: Reference) => r.points.map((p) => fmt(p.x) + ", " + fmt(p.y)).join(" → ");
      return (
        "<h2>" +
        esc(name) +
        "</h2>" +
        pair("Primary", e.primary.text) +
        pair("Paper points", coords(e.primary)) +
        pair("Ratio", "1 : " + fmt(e.ratio)) +
        (check && e.check
          ? pair("Check points", coords(e.check)) +
            pair("Expected / measured", fmt(check.expected) + " / " + fmt(check.actual) + " m") +
            pair("Discrepancy", fmt(check.percent) + "%")
          : "<p>Independent check required.</p>") +
        input("Tolerance (%)", "tolerance" + i, e.tolerance)
      );
    })
    .join("");
  dialog(
    "Scale evidence",
    html,
    () => {
      app.change(
        "Reviewed scale tolerances " +
          entries.map((x, i) => (x.scale ? val("tolerance" + i) : "")).join(" / "),
        (s) => {
          [s.scale, ...s.zones.map((z) => z.scale)].forEach((e, i) => {
            if (e) e.tolerance = Number(val("tolerance" + i));
          });
        },
      );
      choose("select");
    },
    "Save tolerances",
  );
}
function choose(mode: string) {
  if (busy) return;
  scope?.dispose();
  scope = undefined;
  citing = undefined;
  if (mode === "scope") {
    selected = "";
    document.querySelector("main")!.classList.remove("hide");
    scope = scopePanel(
      app,
      paint,
      () => choose("select"),
      (citation, reason, mode) => {
        choose(mode);
        citing = { citation, reason };
        el("hint").textContent = "Trace from page " + citation.page + " and finish manually";
      },
    );
  }
  finder?.dispose();
  finder = undefined;
  if (mode === "search") {
    selected = "";
    document.querySelector("main")!.classList.remove("hide");
    finder = search(app, paint, () => choose("select"), update);
  }
  draft = [];
  tool = mode;
  viewer.pan = mode === "pan";
  el("stage").style.cursor = viewer.pan ? "grab" : mode === "select" ? "default" : "crosshair";
  document.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((b) => {
    b.classList.toggle("active", b.dataset.tool === mode);
    b.setAttribute("aria-pressed", String(b.dataset.tool === mode));
  });
  const tips: Record<string, string> = {
    calibrate: "Pick two points of a known dimension",
    verify: "Pick a second known dimension",
    region: "Pick opposite corners of a scale region",
    cut: "Trace an opening inside the selected area",
    count: "Click each item once",
    polyline: "Click the run endpoints and bends",
    area: "Trace the area corners",
    volume: "Trace the footprint",
  };
  el("action").hidden = !tips[mode];
  el("hint").textContent = tips[mode] ?? "";
  el("finish").hidden = ["calibrate", "verify", "region"].includes(mode);
  update();
}
function pick(p: Point) {
  if (busy) return;
  if (scope) return;
  if (finder) {
    finder.pick(p);
    return;
  }
  if (tool === "select") {
    selected = "";
    update();
    return;
  }
  if (tool === "pan" || tool === "evidence") return;
  if (draft.length && distance(draft.at(-1)!, p) < 0.05) return;
  draft.push(p);
  paint();
  if (tool === "region" && draft.length === 2)
    el("hint").textContent = "Pick a known dimension inside the region";
  if (
    (["verify", "calibrate"].includes(tool) && draft.length === 2) ||
    (tool === "region" && draft.length === 4)
  )
    reference();
}
function reference() {
  const points = draft.slice(-2) as Pair;
  const checking = tool === "verify";
  dialog(
    checking ? "Verify scale" : "Calibrate drawing",
    input("Known distance · include units", "distance", "", "e.g. 12 ft 6 in or 4 m") +
      "<p>Use an issued dimension on this drawing.</p>",
    () => {
      const ref: Reference = { points, text: val("distance"), unit: "ft" };
      const length = parseLength(ref.text);
      const replaced = scaleFor(sheet(), points[0]);
      if (!checking && tool !== "region" && replaced) {
        const affected = sheet().items.filter(
          (t) => t.kind !== "count" && scaleFor(sheet(), t.points[0]) === replaced,
        );
        if (
          !confirm(
            "Replace the current scale and clear its verification? Recalculate " +
              affected.length +
              " traces: " +
              affected.map((t) => t.name).join(", "),
          )
        )
          return;
      }
      app.change((checking ? "Verified " : "Calibrated ") + ref.text, (s, p) => {
        if (tool === "region") {
          const id = crypto.randomUUID();
          const box = {
            id,
            a: draft[0],
            b: draft[1],
            name: "Region " + (s.zones.length + 1),
            scale: evidence("", ref),
          };
          s.zones.push(box);
          box.scale.source = binding(p, s, id);
        } else {
          const old = scaleFor(s, points[0]);
          const region = old && s.zones.find((z) => z.scale === old);
          const target = region ?? s;
          if (checking) {
            if (!old) throw Error("Calibrate the sheet or region first.");
            old.check = ref;
            const result = verification(old)!;
            if (!result.pass)
              notice(
                "Expected " +
                  fmt(length) +
                  " m, measured " +
                  fmt(result.actual) +
                  " m. Error " +
                  fmt(result.percent) +
                  "% exceeds " +
                  old.tolerance +
                  "%. Recalibrate.",
              );
          } else target.scale = evidence(binding(p, s, region?.id), ref);
        }
      });
      choose("select");
    },
    checking ? "Verify" : "Calibrate",
  );
}
function finish() {
  if (!draft.length) throw Error("Place points on the drawing first.");
  if (tool === "cut") {
    app.change("Opening added", (s) => current(s)!.holes.push(draft));
    choose("select");
    return;
  }
  const names: Record<string, string> = {
    area: "Area",
    volume: "Volume",
    polyline: "Length",
    count: "Count",
  };
  if (!names[tool]) return;
  const outstanding = app.project.reviews
    ?.flatMap((r, i) =>
      r.choice !== "retire" && r.kind === tool && r.page === viewer.page && !r.replacement
        ? ['<option value="' + i + '">' + esc(r.name) + "</option>"]
        : [],
    )
    .join("");
  dialog(
    "Add " + names[tool].toLowerCase(),
    input("Measurement name", "traceName", citing?.citation.text ?? names[tool]) +
      (outstanding
        ? '<label>Replaces prior measurement<select id="retrace"><option value="">New work</option>' +
          outstanding +
          "</select></label>"
        : "") +
      '<label>Units<select id="unit"><option value="ft">Feet</option><option value="m">Metres</option></select></label>' +
      (tool === "volume" ? input("Depth", "newDepth", "", "6 in") : "") +
      '<label>Co-location reason (if required)<input id="reason"></label>',
    () => {
      const t = trace(tool as Item["kind"], val("traceName"), draft, val("unit") as Unit);
      if (t.kind === "volume") t.depth = parseLength(val("newDepth"), t.unit);
      t.reason = val("reason");
      const prior = sheet().items.find((x) => duplicate(x, t));
      if (prior) {
        selected = prior.id;
        paint();
        if (!t.reason)
          throw Error(
            "Overlaps " +
              prior.name +
              ". Check the highlighted trace. Give a reason for distinct nearby work.",
          );
      }
      const index = outstanding ? val("retrace") : "";
      app.change((index ? "Retraced " : "Added ") + t.name + (t.reason ? " / " + t.reason : ""), (s, p) => {
        if (citing) {
          p.scope ??= [];
          p.scope.push({ ...citing, trace: t.id, status: "traced" });
        }
        if (index) p.reviews![Number(index)].replacement = t.id;
        s.items.push(t);
      });
      selected = t.id;
      choose("select");
    },
    "Add takeoff",
  );
}
async function loading(fn: () => Promise<void>) {
  if (busy) return;
  if (finder || scope || citing) choose("select");
  busy = true;
  el("app").inert = true;
  try {
    await fn();
    selected = "";
  } finally {
    busy = false;
    el("app").inert = false;
    if (app.project) choose("select");
  }
}
async function navigate(page: number) {
  await loading(async () => {
    await viewer.go(page);
    await app.prepare();
  });
}
function history(back: boolean) {
  app.history(back);
  choose("select");
}
function select(id: string) {
  selected = id;
  choose("select");
}
el("rows").onclick = (e) => {
  const row = (e.target as Element).closest<HTMLElement>("[data-id]");
  if (row) select(row.dataset.id!);
};
let drag: { point: number; ring: number; start: Point; id: string } | undefined;
viewer.overlay.addEventListener("pointerdown", (e) => {
  const target = (e.target as Element).closest<SVGElement>("[data-id]");
  if (!target || tool !== "select" || e.button !== 0) return;
  if (target.dataset.index !== undefined) {
    drag = {
      point: Number(target.dataset.index),
      ring: Number(target.dataset.ring),
      start: viewer.point(e),
      id: target.dataset.id!,
    };
    viewer.overlay.setPointerCapture(e.pointerId);
  } else select(target.dataset.id!);
});
function move(t: Item, index: number, ring: number, p: Point) {
  const points = ring < 0 ? t.points : t.holes[ring];
  points[index] = p;
}
viewer.overlay.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const s = structuredClone(sheet());
  move(s.items.find((t) => t.id === drag!.id)!, drag.point, drag.ring, viewer.point(e));
  draw(viewer.overlay, s, selected, tool, draft);
});
viewer.overlay.addEventListener("pointercancel", () => {
  drag = undefined;
  paint();
});
viewer.overlay.addEventListener("pointerup", (e) => {
  if (!drag) return;
  const d = drag;
  drag = undefined;
  const p = viewer.point(e);
  try {
    if (distance(p, d.start) > 0.1)
      app.change("Moved vertex", (s) => move(s.items.find((t) => t.id === d.id)!, d.point, d.ring, p));
  } catch (err) {
    notice((err as Error).message);
  }
  update();
});
async function backups(preferred?: string) {
  const saved = await recovery.list();
  if (!saved.length) {
    notice("No saved checkpoints on this device.");
    return;
  }
  dialog(
    "Recover a local copy",
    "<p>Browser storage on this device · 10 automatic saves per project and all named backups. A copy preserves the original.</p>" +
      '<label>Checkpoint<select id="checkpoint">' +
      saved
        .map(
          (x, i) =>
            '<option value="' +
            i +
            '">' +
            esc((x.named ? "★ " : "") + x.label + " · " + new Date(x.time).toLocaleString()) +
            "</option>",
        )
        .join("") +
      '</select></label><p id="summary"></p><button type="button" id="deleteBackup">Remove named backup</button>',
    async () => {
      const chosen = saved[Number(val("checkpoint"))];
      let problem = "";
      for (const option of saved.filter((c) => c.project === chosen.project && c.time <= chosen.time)) {
        try {
          const { json, pdf } = await recovery.read(option.id);
          const restored: Project = restoreQuantities(JSON.parse(json));
          validate(restored, true);
          if (
            option.id !== chosen.id &&
            !confirm(
              "Selected checkpoint is unavailable. Recover " +
                new Date(option.time).toLocaleString() +
                " instead? " +
                option.summary,
            )
          )
            return;
          await loading(() => app.open(pdf, restored.label, restored));
          return;
        } catch (error) {
          problem = (error as Error).message;
        }
      }
      throw Error("No usable checkpoint in this project. " + problem);
    },
    "Recover copy",
  );
  function describe() {
    const c = saved[Number(val("checkpoint"))];
    el("summary").textContent = c.summary;
    el("deleteBackup").hidden = !c.named;
  }
  if (preferred)
    el<HTMLSelectElement>("checkpoint").selectedIndex = Math.max(
      0,
      saved.findIndex((x) => x.id === preferred),
    );
  describe();
  el("checkpoint").onchange = describe;
  click("deleteBackup", async () => {
    const c = saved[Number(val("checkpoint"))];
    if (c.named && confirm("Remove this named backup?")) {
      await recovery.remove(c.id);
      el<HTMLDialogElement>("dialog").close();
    }
  });
}
click("revision", () => el("previous").click());
el<HTMLInputElement>("previous").onchange = () =>
  attempt(async () => {
    const field = el<HTMLInputElement>("previous");
    const file = field.files?.[0];
    field.value = "";
    if (file)
      await loading(async () => {
        const { reviewRevision } = await import("./revision-flow.ts");
        await reviewRevision(app, file);
      });
  });
click("showEstimate", () =>
  showEstimate(
    app,
    app.project.hash === sampleHash,
    async (page, id) => {
      if (viewer.page !== page) await navigate(page);
      select(id);
    },
    update,
  ),
);
click("saveProject", async () => {
  const p = app.project;
  const filename = await download(
    await pack(p, app.bytes),
    p.label.replace(/[^a-z0-9_. -]+/gi, "_").slice(0, 100) + ".fieldscale",
    "application/octet-stream",
  );
  if (filename) {
    notice("Saved " + filename);
    if (p === app.project && app.dirty) await app.save();
  }
});
async function importDocument(f: InputDocument | File) {
  await loading(async () => {
    const bytes = new Uint8Array(f instanceof File ? await f.arrayBuffer() : f.data);
    if (/\.fieldscale$/i.test(f.name)) {
      const { project, pdf } = await unpack(bytes);
      if (
        project.label === app.project.label &&
        project.hash !== app.project.hash &&
        !confirm("The project name matches but the source PDF changed. Open a separate copy for review?")
      )
        return;
      await app.open(pdf, project.label, project);
    } else {
      if (
        f.name === app.project.label &&
        (await fingerprint(bytes)) !== app.project.hash &&
        !confirm("Same name, different drawing. Open a separate project without carrying over measurements?")
      )
        return;
      await app.open(bytes, f.name);
    }
  });
}
click("open", async () => {
  if (!window.fieldscale) {
    el("file").click();
    return;
  }
  const file = await window.fieldscale.open();
  if (file) await importDocument(file);
});
el<HTMLInputElement>("file").onchange = () =>
  attempt(async () => {
    const control = el<HTMLInputElement>("file");
    const f = control.files?.[0];
    control.value = "";
    if (f) await importDocument(f);
  });
el("sheet").onchange = () => attempt(() => navigate(Number(val("sheet"))));
click("prev", () => navigate(viewer.page - 1));
click("next", () => navigate(viewer.page + 1));
click("rotate", () => viewer.rotate());
click("fit", () => viewer.fit());
click("zoomIn", () => viewer.magnify(1.25));
click("zoomOut", () => viewer.magnify(0.8));
click("panel", () => document.querySelector("main")!.classList.toggle("hide"));
click("undo", () => history(true));
click("redo", () => history(false));
click("finish", finish);
click("cancel", () => choose("select"));
click("audit", () =>
  dialog(
    "Change history",
    app.project.events.map((x) => "<p>" + esc(x) + "</p>").join("") || "<p>No edits yet.</p>",
    () => {},
    "Done",
  ),
);
click("backup", () => app.save(true));
click("backups", backups);
document.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((b) => {
  b.onclick = () => choose(b.dataset.tool!);
});
el("dialog").addEventListener("close", () => {
  if (tool === "evidence" || ["calibrate", "verify", "region"].includes(tool)) choose("select");
});
window.addEventListener("keydown", (e) => {
  if (
    busy ||
    el("app").inert ||
    document.querySelector("dialog[open]") ||
    /INPUT|SELECT|TEXTAREA/.test((e.target as Element).tagName)
  )
    return;
  if (e.key === "Escape") {
    drag = undefined;
    choose("select");
  }
  if (e.key === "Enter" && draft.length) {
    e.preventDefault();
    attempt(finish);
  }
  if (e.key === "Backspace" && draft.length) {
    e.preventDefault();
    draft.pop();
    paint();
  }
  if (e.ctrlKey && e.key.toLowerCase() === "z") {
    e.preventDefault();
    history(!e.shiftKey);
  }
});
window.addEventListener("beforeunload", (e) => {
  if (app.dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
});
await attempt(() =>
  loading(async () => {
    const bytes = new Uint8Array(await (await fetch("/sample.pdf")).arrayBuffer());
    await app.open(bytes, "Willow Creek · Community Hall");
    seed(app.project, sheet());
    sampleHash = app.project.hash;
  }),
);
async function offerResume() {
  const opening = app.project;
  const list = await recovery.list();
  const resume = el("resume");
  for (const c of list) {
    if (app.project !== opening) return;
    try {
      const { json } = await recovery.read(c.id);
      const project = restoreQuantities(JSON.parse(json));
      validate(project, true);
      const { ledger } = await import("./estimate.ts");
      ledger(project);
      if (app.project !== opening) return;
      resume.textContent = "Recover · " + c.label + " · " + new Date(c.time).toLocaleString();
      resume.title = c.summary;
      resume.hidden = false;
      click("resume", () => backups(c.id));
      return;
    } catch {
      /* Earlier checkpoints remain available. */
    }
  }
  if (list.length) notice("No valid checkpoint found. The stored copies have been preserved.");
}
if (window.fieldscale) {
  const launch = () =>
    attempt(async () => {
      if (busy || document.querySelector("dialog[open]")) {
        notice("Finish the current action, then use Open.");
        return;
      }
      const file = await window.fieldscale!.initial();
      if (file) {
        choose("select");
        await importDocument(file);
      }
    });
  window.fieldscale.onProject(launch);
  await launch();
}
void attempt(offerResume);
