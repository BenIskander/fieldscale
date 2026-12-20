import type { Item, Point } from "./takeoff-types.js";

// Coordinates are upright paper points. Exact allows floating point noise only.
// Near means within 3 points, or a shared collinear segment longer than 3 points.
// Results are review hints and never authorize merging.
const exact = 1e-6;
const near = 3;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const normalize = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

function matching(a: Point[], b: Point[], tolerance: number, cyclic: boolean, reverse: boolean): boolean {
  if (a.length !== b.length || !a.length) return false;
  const n = a.length;
  const matches = (start: number, step: number) =>
    a.every((p, i) => {
      const j = (start + step * i + n) % n;
      return distance(p, b[j]) <= tolerance;
    });
  if (cyclic) {
    for (let j = 0; j < n; j++)
      if (distance(a[0], b[j]) <= tolerance && (matches(j, 1) || (reverse && matches(j, -1)))) return true;
    return false;
  }
  return matches(0, 1) || (reverse && matches(n - 1, -1));
}

function sharedEdge(a: Point, b: Point, c: Point, d: Point): boolean {
  const length = distance(a, b);
  if (length <= exact || distance(c, d) <= exact) return false;
  const ux = (b.x - a.x) / length,
    uy = (b.y - a.y) / length;
  const offset = (p: Point) => Math.abs((p.x - a.x) * uy - (p.y - a.y) * ux);
  if (offset(c) > exact || offset(d) > exact) return false;
  const project = (p: Point) => (p.x - a.x) * ux + (p.y - a.y) * uy;
  const x = project(c),
    y = project(d);
  return Math.min(length, Math.max(x, y)) - Math.max(0, Math.min(x, y)) > near;
}

/** Compare items on the same sheet revision. Scope is kind, name and material. */
export function duplicate(a: Item, b: Item): "exact" | "near" | null {
  if (
    a.kind !== b.kind ||
    normalize(a.name) !== normalize(b.name) ||
    normalize(a.material) !== normalize(b.material)
  )
    return null;
  const x = a.points,
    y = b.points;
  if (
    !x.length ||
    !y.length ||
    x.length > 512 ||
    y.length > 512 ||
    [...x, ...y].some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))
  )
    return null;
  if (a.kind === "count") {
    // Counts are unordered. Repeated locations in otherwise different groups need review.
    const used = new Set<number>();
    for (const p of x) {
      const index = y.findIndex((q, i) => !used.has(i) && distance(p, q) <= exact);
      if (index >= 0) used.add(index);
    }
    if (used.size === x.length && x.length === y.length) return "exact";
    for (const p of x) for (const q of y) if (distance(p, q) <= near) return "near";
    return null;
  }
  const closed = a.kind === "area" || a.kind === "volume" || a.kind === "perimeter";
  // Radius, slope and angle have directional semantics. Angle endpoints may swap.
  const reversible =
    closed || a.kind === "length" || a.kind === "polyline" || a.kind === "diameter" || a.kind === "angle";
  if (matching(x, y, exact, closed, reversible)) return "exact";
  if (matching(x, y, near, closed, reversible)) return "near";
  if (a.kind === "polyline" || a.kind === "length") {
    for (let i = 1; i < x.length; i++)
      for (let j = 1; j < y.length; j++) if (sharedEdge(x[i - 1], x[i], y[j - 1], y[j])) return "near";
  }
  return null;
}
