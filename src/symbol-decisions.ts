import { trace, distance, type Project, type Sheet } from "./project.ts";
import type { Point } from "./takeoff-types.ts";
import type { Match, Region } from "./symbol-types.ts";
export type State = "included" | "excluded" | "existing";
export type Candidate = Match & { state: State; manual?: boolean };
export type ReviewPage = { page: number; items: Candidate[] };
export type Run = {
  name: string;
  date: string;
  hash: string;
  revision: string;
  threshold: number;
  ppi?: number;
  angles?: number[];
  scales?: number[];
  page: number;
  region: Region;
  sheets: ReviewPage[];
};
export const center = (m: Region) => ({ x: m.x + m.width / 2, y: m.y + m.height / 2 });
const normal = (s: string) => s.trim().toLowerCase();
export function suggest(p: Project, page: number, name: string, hits: Match[]): Candidate[] {
  const previous =
    p.searches
      ?.filter((r) => r.hash === p.hash && r.revision === p.revision && normal(r.name) === normal(name))
      .flatMap((r) => r.sheets.filter((s) => s.page === page).flatMap((s) => s.items)) ?? [];
  const existing = p.sheets[page]?.items.filter((t) => t.kind === "count").flatMap((t) => t.points) ?? [];
  return hits.map((h) => {
    const point = center(h);
    const near = (q: Point) => distance(q, point) <= Math.max(3, 0.28 * Math.min(h.width, h.height));
    const state = existing.some(near)
      ? "existing"
      : previous.some((m) => near(center(m)))
        ? "excluded"
        : "included";
    return { ...h, state };
  });
}
export function checkSearch(p: Project) {
  if (p.searches !== undefined && !Array.isArray(p.searches)) throw Error("Invalid search history.");
  for (const run of p.searches ?? []) {
    if (
      run.hash !== p.hash ||
      !run.revision?.trim() ||
      !run.name?.trim() ||
      !Array.isArray(run.sheets) ||
      !Number.isFinite(Date.parse(run.date)) ||
      !(run.threshold >= 0.5 && run.threshold <= 1) ||
      !Number.isSafeInteger(run.page) ||
      run.page < 1
    )
      throw Error("Invalid symbol review.");
    if (run.ppi !== undefined && (!Number.isSafeInteger(run.ppi) || run.ppi < 72 || run.ppi > 200))
      throw Error("Invalid review resolution.");
    for (const list of [run.angles, run.scales])
      if (
        list !== undefined &&
        (!Array.isArray(list) || !list.length || list.length > 12 || !list.every(Number.isFinite))
      )
        throw Error("Invalid review poses.");
    const area = run.region;
    if (
      !p.sheets[run.page] ||
      !area ||
      area.x + area.width > p.sheets[run.page].width + 1e-8 ||
      area.y + area.height > p.sheets[run.page].height + 1e-8 ||
      ![area.x, area.y, area.width, area.height].every(Number.isFinite) ||
      area.x < 0 ||
      area.y < 0 ||
      area.width <= 0 ||
      area.height <= 0
    )
      throw Error("Invalid template region.");
    const seen = new Set<number>();
    for (const s of run.sheets) {
      if (!Number.isSafeInteger(s.page) || seen.has(s.page))
        throw Error("Invalid or duplicate reviewed sheet.");
      seen.add(s.page);
      const target = p.sheets[s.page];
      if (!target || !Array.isArray(s.items)) throw Error("Missing reviewed sheet.");
      for (const m of s.items) {
        if (m.manual !== undefined && typeof m.manual !== "boolean") throw Error("Invalid manual symbol.");
        const c = center(m);
        if (
          !["existing", "included", "excluded"].includes(m.state) ||
          ![m.width, m.height, m.x, m.y, m.score, m.scale, m.angle].every(Number.isFinite) ||
          m.score < 0 ||
          m.score > 1 ||
          m.width <= 0 ||
          m.height <= 0 ||
          c.x < 0 ||
          c.y < 0 ||
          c.x > target.width ||
          c.y > target.height
        )
          throw Error("Invalid symbol location.");
      }
    }
  }
}
function append(s: Sheet, name: string, points: Point[]) {
  const counts = s.items.filter((t) => t.kind === "count");
  const held = counts.flatMap((t) => t.points);
  const same = counts.filter((t) => normal(t.name) === normal(name));
  if (same.length > 1 && points.length)
    throw Error("Several counts have this name. Choose a distinct scope label.");
  if (
    points.some(
      (pt, i) =>
        held.some((q) => distance(q, pt) <= 3) || points.slice(0, i).some((q) => distance(q, pt) <= 3),
    )
  )
    throw Error("Count already marked. Review overlapping positions.");
  if (!points.length) return;
  if (same.length) same[0].points.push(...points);
  else s.items.push(trace("count", name, points));
}
export function commitSearch(p: Project, run: Run) {
  if (run.hash !== p.hash || run.revision !== p.revision) throw Error("Source changed. Search again.");
  for (const s of run.sheets)
    append(p.sheets[s.page], run.name, s.items.filter((m) => m.state === "included").map(center));
  p.searches ??= [];
  p.searches.push(structuredClone(run));
  checkSearch(p);
}
