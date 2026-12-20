import { guardData } from "./quantity-safety.ts";
import { checkLibrary, checkFields, type Assembly } from "./assemblies.ts";
import { checkCitations } from "./scope-evidence.ts";
import { checkSearch } from "./symbol-decisions.ts";
import { pending } from "./review.ts";
import { output, scaleFor, verification, validate, type Project, type Trace } from "./project.ts";
import { adjust, unitFor, type Basis, type Spec } from "./quantity.ts";

export type Revision = { date: string; label: string; lines: Snapshot[] };
export type Snapshot = {
  id: string;
  name: string;
  measured: number;
  quantity: number;
  unit: string;
  scope: string;
};
export type Line = Spec & {
  exclusion?: string;
  id: string;
  trace: string;
  name: string;
  basis: Basis;
  trade: string;
  code: string;
  building: string;
  level: string;
  room: string;
  bid: string;
  division: string;
  section: string;
  detail: string;
  sourceRow: string;
  notes: string;
  order: string;
  sheetRef: string;
  revisionRef: string;
  scope: "base" | "alternate" | "excluded";
  approval?: string;
  override?: { amount: number; reason: string; prior: number; author: string; time: string; unit: string };
};
export type Book = {
  version: 2;
  issueDate?: string;
  package?: string;
  outstanding?: string;
  assemblies?: Assembly[];
  lines: Line[];
  library: Line[];
  notes: string;
  revisions: Revision[];
};
export const emptyBook = (): Book => ({ version: 2, lines: [], library: [], notes: "", revisions: [] });
export function makeLine(t: Trace, basis: Basis, name = t.name): Line {
  return {
    id: crypto.randomUUID(),
    name,
    basis,
    trace: t.id,
    trade: "General",
    code: "",
    building: "",
    level: "",
    room: "",
    bid: "",
    scope: "base",
    division: "",
    section: "",
    detail: "",
    sourceRow: "",
    notes: "",
    order: "",
    sheetRef: "",
    revisionRef: "",
    outputUnit: unitFor(basis, t.unit),
    component: "material",
    waste: "0",
    consumption: "1",
    pack: "",

    deduction: "0",
  };
}
export function sampleBook(slab: Trace, lights: Trace) {
  const book = emptyBook();
  function example(
    t: Trace,
    basis: Basis,
    name: string,
    trade: string,
    division: string,
    section: string,
    waste = "0",
  ) {
    const l = makeLine(t, basis, name);
    Object.assign(l, { trade, division, section, waste });
    if (basis === "volume") l.outputUnit = "CY";
    book.lines.push(l);
  }
  example(slab, "volume", "Ready-mix concrete", "Concrete", "03 Concrete", "Slabs", "5");
  example(slab, "area", "Floor finish", "Finishes", "09 Finishes", "Flooring", "10");
  example(slab, "trim", "Base trim", "Finishes", "09 Finishes", "Trim");
  example(lights, "count", "Light fixtures", "Electrical", "26 Electrical", "Lighting");
  return book;
}
export const basisOptions = (t: Trace): Basis[] =>
  t.kind === "count"
    ? ["count"]
    : t.kind === "polyline"
      ? ["length"]
      : ["area", "trim", "outer", "inner", "total", ...(t.depth > 0 ? ["volume" as const] : [])];
export function evaluate(p: Project, line: Line) {
  const sheet = Object.values(p.sheets).find((s) => s.items.some((t) => t.id === line.trace));
  const t = sheet?.items.find((t) => t.id === line.trace);
  if (!sheet || !t) throw Error("Missing source trace. Resolve its quantity lines first.");
  if (!basisOptions(t).includes(line.basis))
    throw Error("This output is still linked. Resolve linked lines before changing its source.");
  const vars = output(sheet, t).vars;
  const key = ["outer", "inner", "total"].includes(line.basis) ? line.basis + "Perimeter" : line.basis;
  const measured = vars[key];
  const amount = line.override?.amount ?? measured;
  const unit = unitFor(line.basis, t.unit);
  if (
    line.override &&
    (!line.override.author?.trim() ||
      !line.override.reason?.trim() ||
      line.override.unit !== unit ||
      !Number.isFinite(line.override.prior) ||
      !Date.parse(line.override.time))
  )
    throw Error("Complete the override audit record.");
  const result = adjust(amount, line.basis, t.unit, line);
  const scale = t.kind === "count" ? null : scaleFor(sheet, t.points[0]);
  const checked = t.kind === "count" || (scale && verification(scale)?.pass);
  const supported = {
    citation: p.scope?.find((d) => d.trace === t.id),
    name: t.name,
    material: t.material,
    reason: t.reason,
    kind: t.kind,
    sheet: sheet.label,
    hash: p.hash,
    revision: p.revision,
    page: sheet.page,
    transform: sheet.transform,
    assumptions: p.book?.notes ?? "",
    width: sheet.width,
    height: sheet.height,
    id: t.id,
    points: t.points,
    unit,
    scale,
    holes: ["trim", "outer", "length", "count"].includes(line.basis) ? undefined : t.holes,
    depth: line.basis === "volume" ? t.depth : undefined,
    doors: line.basis === "trim" ? t.doors : undefined,
  };
  const { approval, ...inputs } = line;
  const stamp = JSON.stringify([supported, inputs]);
  const problem = !checked ? "Verify scale" : result.purchased <= 0 ? "Check quantity or exclude" : "";
  const approved = line.scope !== "excluded" && !problem && approval === stamp;
  const state = line.scope === "excluded" ? "Excluded" : problem || (approved ? "Approved" : "Review");
  return { line, sheet, t, unit, measured, amount, ...result, stamp, problem, approved, state };
}
export type Entry = ReturnType<typeof evaluate>;
export function ledger(p: Project) {
  guardData(p);
  checkSearch(p);
  checkCitations(p);
  const book = p.book ?? emptyBook();
  if (
    book.version !== 2 ||
    !Array.isArray(book.lines) ||
    !Array.isArray(book.revisions) ||
    !Array.isArray(book.library) ||
    typeof book.notes !== "string"
  )
    throw Error("Unsupported quantity format.");
  for (const v of [book.package, book.issueDate, book.outstanding])
    if (v !== undefined && typeof v !== "string") throw Error("Invalid issue information.");
  checkLibrary(book);
  const ids = new Set<string>(),
    keys = new Set<string>();
  const entries = book.lines.map((line) => {
    if (
      !line.id ||
      ids.has(line.id) ||
      !line.name.trim() ||
      !["base", "alternate", "excluded"].includes(line.scope)
    )
      throw Error("Check line identity and scope.");
    ids.add(line.id);
    checkFields(line);
    const key = JSON.stringify([
      line.trace,
      line.component,
      line.name.trim().toLowerCase(),
      line.scope === "alternate",
    ]);
    if (line.scope !== "excluded" && keys.has(key)) throw Error("This scope component is already linked.");
    if (line.scope !== "excluded") keys.add(key);
    return evaluate(p, line);
  });
  const base = entries.filter((e) => e.line.scope === "base");
  const unmapped = Object.values(p.sheets).flatMap((s) =>
    s.items.filter((t) => !entries.some((e) => e.t.id === t.id)),
  );
  const unresolved = entries.filter((e) => e.state !== "Approved" && e.state !== "Excluded");
  const queue = pending(p);
  const ready =
    !book.outstanding?.trim() &&
    !queue.length &&
    entries.some((e) => e.approved) &&
    !unmapped.length &&
    !unresolved.length;
  return {
    queue,
    entries,
    unmapped,
    unresolved,
    ready,
    working: base.length,
    approved: base.filter((e) => e.approved).length,
    alternate: entries.filter((e) => e.line.scope === "alternate").length,
  };
}
export function reconcile(before: Project, next: Project, history = false) {
  const prior = ledger(before);
  const current = ledger(next);
  const affected: string[] = [];
  for (const e of current.entries) {
    const old = prior.entries.find((x) => x.line.id === e.line.id);
    if ((history && (!old?.approved || old.stamp !== e.stamp)) || (e.line.approval && !e.approved))
      delete e.line.approval;
    if (old && old.stamp !== e.stamp)
      affected.push(
        e.line.name +
          (e.line.override
            ? " [measured " +
              old.measured +
              " to " +
              e.measured +
              " " +
              e.unit +
              "; override " +
              e.amount +
              "]"
            : "") +
          " · " +
          old.purchased +
          " " +
          old.line.outputUnit +
          " → " +
          e.purchased +
          " " +
          e.line.outputUnit,
      );
  }
  return affected;
}
export function approve(p: Project, id: string) {
  validate(p, true);
  const e = ledger(p).entries.find((x) => x.line.id === id);
  if (!e || e.problem || e.line.scope === "excluded")
    throw Error(e?.problem || "Resolve the line before approval.");
  e.line.approval = e.stamp;
}
export function snapshot(p: Project): Snapshot[] {
  return ledger(p).entries.map(({ line, measured, purchased }) => ({
    id: line.id,
    name: line.name,
    measured,
    quantity: purchased,
    unit: line.outputUnit,
    scope: line.scope,
  }));
}
export type Layout = "trade" | "boq";
export function handoff(p: Project, layout: Layout) {
  validate(p, true);
  const l = ledger(p);
  if (!l.ready) throw Error("Resolve outstanding, unapproved and unmapped work before final export.");
  const approved = l.entries.filter((e) => e.approved && e.line.scope !== "excluded");
  if (layout === "boq" && approved.some((e) => !e.line.division.trim()))
    throw Error("Enter a documented division for each line before BOQ export.");
  const items = approved.map((e, i) => {
    const x = e.line;
    const reference = e.sheet.label + " · p." + e.sheet.page + " / " + e.t.id;
    const basis = [
      x.basis + " " + e.measured + " " + e.unit,
      x.override ? "Override " + x.override.amount + " " + e.unit + " · " + x.override.reason : "",
      +x.deduction ? "Deduct " + x.deduction + " " + e.unit : "",
      +x.consumption !== 1 ? "Factor " + x.consumption : "",
      +x.waste ? "Waste " + x.waste + "%" : "",
      x.pack ? e.packs + " packs × " + x.pack : "",
      x.notes,
      p.book?.notes,
      x.building,
      x.level,
      x.room,
      x.bid,
      x.code,
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      id: i + 1,
      trade: x.trade,
      division: x.division,
      section: x.section,
      description: x.name,
      quantity: e.purchased,
      unit: x.outputUnit,
      detail: x.detail,
      sheet: x.sheetRef || e.sheet.label,
      revision: x.revisionRef || p.revision,
      source: x.sourceRow || reference,
      measurement: e.t.id,
      notes: basis,
      scope: x.scope,
      order: x.order,
    };
  });
  return {
    layout,
    project: p.label,
    package: p.book?.package || "",
    revision: p.revision,
    issueDate: p.book?.issueDate || "",
    items,
  };
}
