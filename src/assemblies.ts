import type { Book, Line } from "./estimate.ts";
import type { Trace } from "./project.ts";
import { adjust } from "./quantity.ts";

export type Assembly = { label: string; version: number; unit: Trace["unit"]; components: Line[] };
export function template(l: Line): Line {
  const copy = structuredClone(l);
  delete copy.approval;
  delete copy.override;
  return {
    ...copy,
    sheetRef: "",
    revisionRef: "",
    sourceRow: "",
    detail: "",
    id: crypto.randomUUID(),
    trace: "",
  };
}
export function saveAssembly(b: Book, t: Trace, label: string) {
  const components = b.lines.filter((l) => l.trace === t.id).map(template);
  if (!components.length || !label.trim()) throw Error("Choose a linked trace and enter a name.");
  b.assemblies ??= [];
  const library = b.assemblies;
  const version = 1 + library.filter((a) => a.label === label).length;
  library.push({ label, version, unit: t.unit, components });
}
export function applyAssembly(b: Book, t: Trace, index: number) {
  const a = b.assemblies?.[index];
  if (!a || a.unit !== t.unit) throw Error("Choose an assembly with matching measurement units.");
  for (const l of a.components) b.lines.push({ ...template(l), trace: t.id });
}
export function checkFields(line: Line) {
  for (const k of [
    "name",
    "code",
    "trade",
    "division",
    "section",
    "detail",
    "sourceRow",
    "notes",
    "order",
    "sheetRef",
    "revisionRef",
    "room",
    "building",
    "level",
    "bid",
    "trace",
    "id",
    "outputUnit",
    "pack",

    "consumption",
    "waste",
    "deduction",
  ] as const)
    if (typeof line[k] !== "string") throw Error("Invalid estimate field.");
  if (!line.name.trim() || !line.id || !["base", "alternate", "excluded"].includes(line.scope))
    throw Error("Check line identity and scope.");
  if (
    (line.exclusion !== undefined && typeof line.exclusion !== "string") ||
    (line.scope === "excluded" && !line.exclusion?.trim())
  )
    throw Error("State the reason for this exclusion.");
  if (line.approval !== undefined && typeof line.approval !== "string")
    throw Error("Invalid approval format.");
  if (!line.trade.trim() || (line.order !== "" && !/^\d{1,5}$/.test(line.order)))
    throw Error("Provide a trade and a valid optional order.");
}
export function checkLibrary(book: Book) {
  const ids = new Set<string>();
  const check = (line: Line) => {
    checkFields(line);
    if (line.trace !== "" || line.approval !== undefined || line.override !== undefined || ids.has(line.id))
      throw Error("Invalid library line.");
    ids.add(line.id);
    if (!/^(?:\d{1,12}(?:\.\d{1,12})?|\.\d{1,12})$/.test(line.deduction))
      throw Error("Invalid template deduction.");
    adjust(0, line.basis, "ft", { ...line, deduction: "0" });
  };
  book.library.forEach(check);
  if (book.assemblies !== undefined && !Array.isArray(book.assemblies)) throw Error("Invalid assemblies.");
  const versions = new Map<string, number>();
  for (const a of book.assemblies ?? []) {
    if (
      !a.label.trim() ||
      !["ft", "m"].includes(a.unit) ||
      !Array.isArray(a.components) ||
      !a.components.length ||
      a.version !== (versions.get(a.label) ?? 0) + 1
    )
      throw Error("Invalid assembly.");
    versions.set(a.label, a.version);
    a.components.forEach(check);
  }
  for (const r of book.revisions) {
    if (!r.label.trim() || !Number.isFinite(Date.parse(r.date)) || !Array.isArray(r.lines))
      throw Error("Invalid estimate comparison.");
    const seen = new Set<string>();
    for (const x of r.lines) {
      if (
        !x.id.trim() ||
        seen.has(x.id) ||
        !x.name.trim() ||
        !Number.isFinite(x.measured) ||
        x.measured < 0 ||
        !["base", "alternate", "excluded"].includes(x.scope) ||
        !Number.isFinite(x.quantity) ||
        x.quantity < 0 ||
        !x.unit
      )
        throw Error("Invalid snapshot quantity line.");
      seen.add(x.id);
    }
  }
}
