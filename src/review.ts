import type { Project, Trace } from "./project.ts";
import type { Registration } from "./registration.ts";
export type Decision = "retain" | "retrace" | "retire";
export type Review = {
  source: string;
  page: number;
  oldPage: number;
  revision: string;
  trace: string;
  name: string;
  kind: Trace["kind"];
  choice: Decision;
  matrix: Registration;
  replacement?: string;
};
export function pending(p: Project) {
  const reviews = p.reviews ?? [];
  if (!Array.isArray(reviews)) throw Error("Invalid review history.");
  const seen = new Set<string>();
  return reviews.filter((r) => {
    const key = JSON.stringify([r.source, r.oldPage, r.trace]);
    if (
      seen.has(key) ||
      !r.revision?.trim() ||
      !r.name?.trim() ||
      !r.trace ||
      !["polyline", "area", "volume", "count", "perimeter"].includes(r.kind) ||
      !p.sheets[r.page] ||
      !Number.isSafeInteger(r.oldPage) ||
      r.oldPage < 1 ||
      !/^[a-f0-9]{64}$/.test(r.source) ||
      r.source === p.hash ||
      !["retain", "retire", "retrace"].includes(r.choice) ||
      !r.matrix?.pass ||
      !(r.matrix.error >= 0 && r.matrix.error <= 2)
    )
      throw Error("Invalid revision decision.");
    seen.add(key);
    if (r.choice === "retire") return false;
    if (!r.replacement) return true;
    const t = p.sheets[r.page].items.find((t) => t.id === r.replacement);
    if (!t || t.kind !== r.kind) throw Error("Invalid replacement trace.");
    return false;
  });
}
