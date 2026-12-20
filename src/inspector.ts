import { output, scaleFor, verification, type Sheet, type Trace, type Evidence } from "./project.ts";
import { esc, input, button } from "./shell.ts";
export const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 3 });
export const pair = (a: string, b: string) =>
  '<div class="pair"><span>' + esc(a) + "</span><b>" + esc(b) + "</b></div>";
export function rows(sheet: Sheet, selected: string) {
  const list: string[] = [];
  for (const t of sheet.items) {
    const { value, unit, vars: v } = output(sheet, t);
    const status =
      t.kind === "count" ? "Count" : verificationOf(scaleFor(sheet, t.points[0])) ? "Checked" : "Provisional";
    function add(name: string, qty: number, u: string, color: string, description: string) {
      list.push(`<button class="row ${selected === t.id ? "active" : ""}" data-id="${esc(t.id)}">
    <span class="swatch" style="background:${color}"></span><strong>${esc(name)}<small>${esc(description)}</small></strong>
    <b>${fmt(qty)} ${esc(u)}</b></button>`);
    }
    add(
      t.name,
      value,
      unit,
      t.kind === "count" ? "#ed9023" : t.kind === "polyline" ? "#824fc1" : "#109678",
      status + " · " + sheet.label,
    );
    if (t.kind === "area" && v.volume)
      add(t.name + " volume", v.volume, t.unit + "³", "#4287ca", "Net area × depth");
    if (v.trim !== undefined)
      add(
        "Outer trim",
        v.trim,
        t.unit,
        "#638089",
        t.doors ? "Less " + fmt(t.doors) + " " + t.unit + " of doors" : "Outer boundary",
      );
  }
  return list.join("") || "<p>Choose a drawing tool to add your first measurement.</p>";
}
export const verificationOf = (scale?: Evidence) => scale && verification(scale)?.pass;
export function inspector(s: Sheet, t?: Trace) {
  if (!t)
    return (
      "<h2>Sheet details</h2>" +
      pair("Source", s.label) +
      pair("Scale regions", String(s.zones.length)) +
      "<p>Select a trace to inspect the source and change its dimensions.</p>"
    );
  const { vars: v } = output(s, t);
  const u = t.unit;
  let html = "<h2>Measurement details</h2>" + input("Name", "name", t.name);
  if (v.area !== undefined) {
    html += pair("Gross area", fmt(v.gross) + " " + u + "²");
    for (const [i, h] of t.holes.entries()) {
      html += pair(
        "Opening " + (i + 1),
        fmt(v["openingArea" + i]) + " " + u + "² · " + fmt(v["openingEdge" + i]) + " " + u + " edge",
      );
      if (isRectangle(h))
        html += input(
          "Opening width (" + u + ")",
          "openingWidth" + (i || ""),
          +((h[1].x - h[0].x) * factor(s, t)).toPrecision(12),
        );
      html += '<button data-cut="' + i + '">Remove opening ' + (i + 1) + "</button>";
    }
    html +=
      pair("Total deducted", fmt(v.deduction) + " " + u + "²") +
      pair("Net area", fmt(v.area) + " " + u + "²") +
      pair(
        "Outer / inner / total",
        [v.outerPerimeter, v.innerPerimeter, v.totalPerimeter].map(fmt).join(" / ") + " " + u,
      );
    html += input(
      "Depth (optional for area)",
      "depth",
      t.depth
        ? +(t.depth / (u === "ft" ? 0.0254 : 0.001)).toPrecision(12) + (u === "ft" ? " in" : " mm")
        : "0",
    );
    html += input("Outer trim deduction (" + u + ")", "doors", t.doors);
  }
  return (
    html +
    '<div class="actions"><button class="primary" id="applyEdit">Apply changes</button>' +
    (v.area !== undefined ? '<button id="cut">Cut opening</button>' : "") +
    button("fork", "layers", "Fork as independent scope") +
    button("remove", "trash-2", "Delete trace") +
    "</div><p>Drag a handle to move a vertex. Edits affect all quantities linked to this trace.</p>"
  );
}
export const factor = (s: Sheet, t: Trace) =>
  scaleFor(s, t.points[0])!.ratio * (t.unit === "ft" ? 1 / 864 : 0.0254 / 72);
export function isRectangle(h: Trace["points"]) {
  const [a, b, c, d] = h;
  return h.length === 4 && a.x < b.x && a.y < d.y && a.y === b.y && b.x === c.x && c.y === d.y && a.x === d.x;
}
