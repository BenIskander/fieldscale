import type { Project } from "./project.ts";
import type { Line } from "./estimate.ts";

// Exclude financial fields from records, including extension objects and serialized legacy stamps.
const forbidden =
  /^(?:price|priceUnit|unitPrice|cost|unitCost|extendedCost|cents|currency|rate|perPack|quote|formula|payment|invoice|budget|amountDue)$/i;
export const financialText = (s: string) =>
  /(?:[$£€¥]\s*[+-]?\s*\d|\b(?:USD|EUR|GBP|CAD|AUD)\s*\d|\d\s*(?:USD|EUR|GBP|CAD|AUD|dollars?)\b|"(?:price|rate|cents|currency|priceUnit)"\s*:)/i.test(
    s,
  );
export function guardData(value: unknown) {
  if (typeof value === "string" && financialText(value))
    throw Error("Keep financial information in your separate workbook. Remove it before saving.");
  if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      if (forbidden.test(key)) throw Error("Unsupported field in quantity record.");
      guardData(entry);
    }
  }
}

// Only upgrade a detached parsed copy. Original archives and earlier checkpoints stay intact.
export function restoreQuantities(value: unknown): Project {
  const project = value as Project;
  if (!project || project.version !== 1 || !project.sheets)
    throw Error("Invalid or unsupported project schema.");
  type OldLine = Line & { priceUnit?: string };
  const legacy = project.book as unknown as { version: number; lines: OldLine[] } | undefined;
  let migrated = false;
  if (legacy?.version === 1) {
    if (!Array.isArray(legacy.lines)) throw Error("Invalid legacy book.");
    const lines = legacy.lines.map((x): Line => {
      if (!["base", "alternate", "excluded", "allowance"].includes(x.scope))
        throw Error("Unsupported legacy scope.");
      const excluded = x.scope === "excluded";
      const scope = x.scope === "alternate" ? "alternate" : excluded ? "excluded" : "base";
      return {
        id: x.id,
        trace: x.trace,
        name: x.name,
        basis: x.basis,
        trade: x.trade,
        code: x.code,
        building: x.building,
        level: x.level,
        room: x.room,
        bid: x.bid,
        division: "",
        section: "",
        detail: "",
        sourceRow: "",
        notes: "",
        order: "",
        sheetRef: "",
        revisionRef: "",
        outputUnit: x.component === "material" ? (x.priceUnit ?? "") : "HR",
        component: x.component,
        waste: x.waste,
        consumption: x.consumption,
        pack: x.pack,
        deduction: x.deduction,
        scope,
        exclusion: excluded ? x.exclusion : undefined,
      };
    });
    project.book = {
      version: 2,
      lines,
      notes: "",
      library: [],
      revisions: [],
      outstanding:
        "Legacy copy. Reconcile assumptions, exclusions, assemblies and prior overrides against the original before approving.",
    };
    migrated = true;
  }
  for (const sheet of Object.values(project.sheets)) {
    for (const t of sheet.items) {
      if ("price" in t || "formula" in t) {
        Reflect.deleteProperty(t, "price");
        Reflect.deleteProperty(t, "formula");
        migrated = true;
      }
    }
  }
  if (migrated) {
    project.events = ["Imported legacy copy. Review all quantities against original records."];
    for (const line of project.book?.lines ?? []) delete line.approval;
  }
  guardData(project);
  return project;
}
