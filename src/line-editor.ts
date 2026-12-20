import "./line-editor.css";
import { basisOptions, evaluate, type Line } from "./estimate.ts";
import { unitFor, type Basis } from "./quantity.ts";
import type { Project } from "./project.ts";
import { esc } from "./shell.ts";

const inputs = [
  "name",
  "trade",
  "code",
  "building",
  "level",
  "room",
  "bid",
  "waste",
  "consumption",
  "pack",
  "outputUnit",
  "deduction",
  "component",
  "scope",
  "division",
  "section",
  "detail",
  "sourceRow",
  "notes",
  "order",
  "sheetRef",
  "revisionRef",
] as const;
type Field = (typeof inputs)[number];
const unitChoices = ["SF", "m²", "LF", "m", "CF", "CY", "m³", "EA", "HR"];
const option = (value: string, label: string, selected: string) =>
  `<option value="${esc(value)}"${value === selected ? " selected" : ""}>${esc(label)}</option>`;
const field = (label: string, key: string, value: string, type = "text", extra = "") =>
  `<label>${esc(label)}<input name="${esc(key)}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const select = (label: string, key: string, values: string[], value: string) =>
  `<label>${esc(label)}<select name="${esc(key)}">${values.map((v) => option(v, v, value)).join("")}</select></label>`;

/** Edit a detached copy. The caller owns persistence and approval. */
export async function editLine(
  project: Project,
  line: Line,
): Promise<{ line: Line; saveTemplate: boolean } | null> {
  const dialog = document.createElement("dialog");
  dialog.className = "fs-line-editor";
  dialog.setAttribute("aria-label", "Edit quantity line");
  const form = document.createElement("form");
  const traces = Object.values(project.sheets).flatMap((s) => s.items.map((t) => ({ t, s })));
  const current = traces.find(({ t }) => t.id === line.trace);
  if (!current) throw Error("Missing source trace.");
  const library = project.book?.library ?? [];
  form.innerHTML = `
    <header><div><small>QUANTITY LINE</small><h2>Edit quantity line</h2></div><button type="button" data-close aria-label="Close">×</button></header>
    <div class="editor-body">
      <label>Quantity template<select name="preset">${option("", "Choose a saved preset", "")}${library.map((l, i) => option(String(i), (l.name || l.trade) + " / " + l.component + " #" + (i + 1), String(-1))).join("")}</select></label>
      <fieldset><legend>Measurement</legend><div class="editor-grid">
        <label>Source trace<select name="trace">${traces.map(({ t, s }) => option(t.id, s.label + " · " + t.name, line.trace)).join("")}</select></label>
        <label>Output basis<select name="basis"></select></label>
        ${field("Line name", "name", line.name)}
        ${select("Scope", "scope", ["base", "alternate", "excluded"], line.scope)}
        ${field("Reason if excluded", "exclusion", line.exclusion ?? "")}
      </div></fieldset>
      <fieldset><legend>Quantity adjustments</legend><div class="editor-grid">
        ${select("Component", "component", ["material", "labor", "equipment"], line.component)}
        ${select("Output unit", "outputUnit", unitChoices, line.outputUnit)}
        ${field("Deduction in measured units", "deduction", line.deduction)}
        ${field("Consumption per unit", "consumption", line.consumption)}
        ${field("Waste (%)", "waste", line.waste)}
        ${field("Pack size (optional)", "pack", line.pack)}
      </div><p>Adjustments apply after deduction. Pack quantities round up.</p></fieldset>
      <fieldset><legend>Measurement override</legend>
        <label class="editor-check"><input type="checkbox" name="useOverride"${line.override ? " checked" : ""}> Use a custom quantity</label>
        <div class="editor-grid">
          ${field("Override quantity", "amount", line.override ? String(line.override.amount) : "")}
          ${field("Author", "author", line.override?.author ?? "")}
        </div>
        <label>Reason<textarea name="reason" rows="2">${esc(line.override?.reason ?? "")}</textarea></label>
        <p data-audit></p><button type="button" data-restore>Restore measured quantity</button>
      </fieldset>
      <fieldset><legend>Classification and references</legend><div class="editor-grid">
        ${field("Trade", "trade", line.trade)}${field("Classification code", "code", line.code)}
        ${field("Building", "building", line.building)}${field("Level", "level", line.level)}
        ${field("Room", "room", line.room)}${field("Bid package", "bid", line.bid)}
        ${field("Division", "division", line.division)}${field("Section", "section", line.section)}
        ${field("Detail", "detail", line.detail)}${field("Source row", "sourceRow", line.sourceRow)}
        ${field("Trade order (optional)", "order", line.order)}${field("Sheet reference", "sheetRef", line.sheetRef)}
        ${field("Revision reference", "revisionRef", line.revisionRef)}${field("Notes", "notes", line.notes)}
      </div></fieldset>
      <section class="editor-preview" aria-live="polite"><h3>Live calculation</h3><div data-preview></div></section>
      <label class="editor-check"><input type="checkbox" name="template"> Save these quantity inputs as a template</label>
      <p data-error role="alert"></p>
    </div>
    <footer><button type="button" data-close>Cancel</button><button class="editor-primary" type="submit">Review changes</button></footer>`;
  dialog.append(form);
  document.body.append(dialog);
  const control = (name: string) =>
    form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  const value = (name: string) => control(name).value.trim();
  const checked = (name: string) => (control(name) as HTMLInputElement).checked;
  const basis = () => control("basis") as HTMLSelectElement;
  const refreshBasis = (preferred: string) => {
    const t = traces.find((x) => x.t.id === value("trace"))?.t;
    const options = t ? basisOptions(t) : [];
    basis().innerHTML = options.map((b) => option(b, b, preferred)).join("");
    if (options.includes(preferred as Basis)) basis().value = preferred;
  };
  refreshBasis(line.basis);
  let reviewed = "";
  const build = (): Line => {
    const next = structuredClone(line);
    for (const key of inputs) (next as unknown as Record<Field, string>)[key] = value(key);
    next.exclusion = value("exclusion");
    if (value("scope") === "excluded" && !next.exclusion) throw Error("State why the work is excluded.");
    next.scope = value("scope") as Line["scope"];
    next.component = value("component") as Line["component"];
    next.trace = value("trace");
    next.basis = value("basis") as Basis;
    delete next.override;
    if (checked("useOverride")) {
      const text = value("amount");
      if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) throw Error("Enter a non-negative override quantity.");
      const amount = Number(text);
      if (!Number.isFinite(amount)) throw Error("Invalid override quantity.");
      const measured = evaluate(project, next);
      const author = value("author"),
        reason = value("reason");
      if (!author || !reason) throw Error("An override requires an author and reason.");
      const unit = measured.unit;
      const same =
        line.override &&
        line.override.amount === amount &&
        line.override.author === author &&
        line.override.reason === reason &&
        line.override.unit === unit &&
        line.trace === next.trace &&
        line.basis === next.basis;
      next.override = same
        ? structuredClone(line.override!)
        : {
            amount,
            author,
            reason,
            unit,
            prior: line.override?.amount ?? measured.measured,
            time: new Date().toISOString(),
          };
    }
    const { approval: _, ...before } = line;
    const { approval: __, ...after } = next;
    if (JSON.stringify(before) !== JSON.stringify(after)) delete next.approval;
    return next;
  };
  const preview = () => {
    reviewed = "";
    (form.querySelector('button[type="submit"]') as HTMLButtonElement).textContent = "Review changes";
    const panel = form.querySelector("[data-preview]") as HTMLElement;
    const audit = form.querySelector("[data-audit]") as HTMLElement;
    const error = form.querySelector("[data-error]") as HTMLElement;
    error.textContent = "";
    try {
      const next = build(),
        e = evaluate(project, next);
      audit.textContent = next.override
        ? `Previous quantity ${next.override.prior} ${next.override.unit} · ${next.override.time}`
        : "Measured quantity will be used.";
      panel.innerHTML = `<dl><dt>Measured</dt><dd>${esc(e.measured)} ${esc(e.unit)}</dd>
        <dt>Effective</dt><dd>${esc(e.amount)} ${esc(e.unit)}</dd>
        <dt>Quantity after adjustments</dt><dd>${esc(e.quantity)} ${esc(next.outputUnit)}</dd>
        <dt>Purchased</dt><dd>${esc(e.purchased)} · ${esc(e.packs)} packs</dd>
        </dl>`;
    } catch (error) {
      panel.textContent = (error as Error).message;
    }
  };
  form.addEventListener("input", preview);
  form.addEventListener("change", () => {
    refreshBasis(value("basis"));
    preview();
  });
  control("trace").addEventListener("change", () => {
    refreshBasis("");
    const t = traces.find((x) => x.t.id === value("trace"))?.t;
    if (t && value("component") === "material")
      control("outputUnit").value = unitFor(value("basis") as Basis, t.unit);
    preview();
  });
  control("basis").addEventListener("change", () => {
    const t = traces.find((x) => x.t.id === value("trace"))?.t;
    if (t && value("component") === "material")
      control("outputUnit").value = unitFor(value("basis") as Basis, t.unit);
    preview();
  });
  control("component").addEventListener("change", () => {
    const t = traces.find((x) => x.t.id === value("trace"))?.t;
    if (value("component") === "material" && t) {
      control("outputUnit").value = unitFor(value("basis") as Basis, t.unit);
    } else {
      control("outputUnit").value = "HR";
      control("waste").value = "0";
      control("pack").value = "";
    }
    preview();
  });
  control("preset").addEventListener("change", () => {
    if (value("preset") === "") return;
    const preset = library[Number(value("preset"))];
    if (!preset) return;
    for (const key of inputs) control(key).value = preset[key];
    control("exclusion").value = preset.exclusion ?? "";
    refreshBasis(preset.basis);
    preview();
  });
  (form.querySelector("[data-restore]") as HTMLButtonElement).onclick = () => {
    (control("useOverride") as HTMLInputElement).checked = false;
    control("amount").value = "";
    control("author").value = "";
    control("reason").value = "";
    preview();
  };
  preview();
  return new Promise((resolve) => {
    const finish = (result: { line: Line; saveTemplate: boolean } | null) => {
      dialog.close();
      dialog.remove();
      resolve(result);
    };
    form.querySelectorAll<HTMLButtonElement>("[data-close]").forEach((b) => {
      b.onclick = () => finish(null);
    });
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      finish(null);
    });
    form.onsubmit = (e) => {
      e.preventDefault();
      const error = form.querySelector("[data-error]") as HTMLElement;
      try {
        const next = build();
        if (!next.name) throw Error("Enter a line name.");
        const result = evaluate(project, next);
        // A new override gets a timestamp when built. Use stable input values for review.
        const reviewKey = JSON.stringify(Array.from(new FormData(form).entries()));
        if (reviewed !== reviewKey) {
          reviewed = reviewKey;
          const prior = evaluate(project, line);
          error.textContent = `Review measured quantity ${prior.measured} → ${result.measured} and adjusted quantity ${prior.purchased} → ${result.purchased}. Confirm to apply these inputs.`;
          (form.querySelector('button[type="submit"]') as HTMLButtonElement).textContent = "Confirm changes";
          return;
        }
        finish({ line: next, saveTemplate: checked("template") });
      } catch (err) {
        error.textContent = (err as Error).message;
      }
    };
    dialog.showModal();
  });
}
