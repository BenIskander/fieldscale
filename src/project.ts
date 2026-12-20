import { calibration, measure, validateScales } from "./takeoff-geometry.ts";
import { duplicate } from "./duplicates.ts";
import { parseLength } from "./dimension.ts";
import type { Point, Item, Scale, Zone, Unit } from "./takeoff-types.ts";

export type Pair = [Point, Point];
export type Reference = { points: Pair; text: string; unit: Unit };
export type Evidence = Scale & {
  version: 1;
  source: string;
  primary: Reference;
  check?: Reference;
  tolerance: number;
};
export type Trace = Item & { doors: number; reason?: string };
export type Region = Zone & { scale: Evidence };
export type Sheet = {
  page: number;
  width: number;
  height: number;
  transform: string;
  label: string;
  scale?: Evidence;
  zones: Region[];
  items: Trace[];
};
export type Project = {
  scope?: import("./scope-evidence.ts").ScopeDecision[];
  searches?: import("./symbol-decisions.ts").Run[];
  reviews?: import("./review.ts").Review[];
  book?: import("./estimate.ts").Book;
  version: 1;
  id: string;
  label: string;
  hash: string;
  revision: string;
  sheets: Record<number, Sheet>;
  events: string[];
};
export function binding(project: Project, sheet: Sheet, region = "sheet") {
  const box = sheet.zones.find((z) => z.id === region);
  return JSON.stringify([
    project.hash,
    project.revision,
    sheet.page,
    sheet.width,
    sheet.height,
    sheet.transform,
    region,
    box?.a,
    box?.b,
  ]);
}
export function evidence(source: string, primary: Reference, check?: Reference, tolerance = 0.5): Evidence {
  const knownMetres = parseLength(primary.text, primary.unit);
  const ratio = calibration(...primary.points, knownMetres);
  return {
    version: 1,
    name: primary.text,
    source,
    primary,
    reference: primary.points,
    knownMetres,
    ratio,
    check,
    tolerance,
  };
}
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export function verification(scale: Evidence) {
  if (!scale.check) return;
  const { points, text, unit } = scale.check;
  const expected = parseLength(text, unit);
  const actual = (distance(...points) * scale.ratio * 0.0254) / 72;
  const percent = (100 * Math.abs(actual - expected)) / expected;
  return { expected, actual, percent, pass: percent <= scale.tolerance + 1e-10 };
}
function validateReference(project: Project, s: Sheet, e: Evidence, id = "sheet", working = false) {
  if (
    e.version !== 1 ||
    e.source !== binding(project, s, id) ||
    !e.primary ||
    !Number.isFinite(e.tolerance) ||
    e.tolerance < 0 ||
    e.tolerance > 10
  )
    throw Error("Missing or stale calibration evidence.");
  const rebuilt = evidence(e.source, e.primary);
  if (
    e.ratio !== rebuilt.ratio ||
    e.knownMetres !== rebuilt.knownMetres ||
    JSON.stringify(e.reference) !== JSON.stringify(e.primary.points)
  )
    throw Error("Calibration evidence changed.");
  for (const ref of [e.primary, e.check]) {
    if (!ref) continue;
    if (ref.points.length !== 2 || distance(...ref.points) < 1)
      throw Error("Use two distinct reference points.");
    for (const p of ref.points) onSheet(s, p);
    const line = { ...evidence(e.source, ref) };
    validateScales({
      ...s,
      scale: id === "sheet" ? line : s.scale,
      zones: s.zones.map((z) => (z.id === id ? { ...z, scale: line } : z)),
    });
  }
  if (e.check) {
    const [a, b] = e.primary.points;
    const [c, d] = e.check.points;
    const side = (p: Point) =>
      Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / distance(a, b);
    if (Math.max(side(c), side(d)) <= Math.max(2, Math.min(distance(a, b), distance(c, d)) * 0.05))
      throw Error("Use another dimension away from the original line.");
    const result = verification(e);
    if (!working && result && !result.pass)
      throw Error("Scale check failed by " + result.percent.toFixed(3) + "%. Recalibrate before proceeding.");
  }
}
function onSheet(s: Sheet, p: Point) {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < 0 || p.y < 0 || p.x > s.width || p.y > s.height)
    throw Error("Keep every point inside this sheet.");
}
export function scaleFor(s: Sheet, p: Point) {
  return (
    s.zones.find(
      (z) =>
        p.x > Math.min(z.a.x, z.b.x) &&
        p.x < Math.max(z.a.x, z.b.x) &&
        p.y > Math.min(z.a.y, z.b.y) &&
        p.y < Math.max(z.a.y, z.b.y),
    )?.scale ?? s.scale
  );
}
export function output(s: Sheet, t: Trace) {
  const measured = measure(s, t);
  const v = measured.vars;
  if (t.kind === "area" || t.kind === "volume") {
    const depth = t.depth / (t.unit === "ft" ? 0.3048 : 1);
    if (
      !Number.isFinite(depth) ||
      depth < 0 ||
      !Number.isFinite(t.doors) ||
      t.doors < 0 ||
      t.doors >= v.outerPerimeter
    )
      throw Error("Check depth and outer-edge deductions.");
    v.trim = v.outerPerimeter - t.doors;
    if (depth > 0) v.volume = depth * v.area;
  }
  return measured;
}
export function validate(project: Project, working = false) {
  if (
    project.version !== 1 ||
    !project.revision?.trim() ||
    !project.id ||
    !project.label?.trim() ||
    !Array.isArray(project.events) ||
    !project.events.every((x) => typeof x === "string") ||
    !/^[a-f0-9]{64}$/.test(project.hash)
  )
    throw Error("Invalid source or unsupported project version.");
  const ids = new Set<string>();
  for (const [key, s] of Object.entries(project.sheets)) {
    if (
      !Number.isSafeInteger(s.page) ||
      s.page < 1 ||
      key !== String(s.page) ||
      !s.transform ||
      !s.label ||
      ![s.width, s.height].every((n) => Number.isFinite(n) && n > 0)
    )
      throw Error("Invalid sheet registration.");
    validateScales(s);
    if (s.scale) validateReference(project, s, s.scale, "sheet", working);
    for (const z of s.zones) {
      if (!z.id || ids.has(z.id) || z.id === "sheet") throw Error("Duplicate region.");
      ids.add(z.id);
      onSheet(s, z.a);
      onSheet(s, z.b);
      validateReference(project, s, z.scale, z.id, working);
    }
    for (const [i, t] of s.items.entries()) {
      if (
        typeof t.id !== "string" ||
        !t.id.trim() ||
        !["ft", "m"].includes(t.unit) ||
        ids.has(t.id) ||
        !t.name.trim() ||
        !["polyline", "count", "area", "volume", "perimeter"].includes(t.kind)
      )
        throw Error("Invalid or duplicate measurement.");
      ids.add(t.id);
      for (const path of [t.points, ...t.holes]) for (const p of path) onSheet(s, p);
      if (t.kind !== "count" && !working && !scaleFor(s, t.points[0])?.check)
        throw Error("Verify scale before approval.");
      output(s, t);
      if (
        t.kind === "count" &&
        !t.reason?.trim() &&
        t.points.some((p, i) => t.points.slice(0, i).some((q) => distance(p, q) <= 3))
      )
        throw Error("Nearby count points. Confirm the locations and enter a co-location reason.");
      for (const other of s.items.slice(0, i)) {
        const comparison = duplicate(t, other);
        if (comparison === "exact")
          throw Error("This measurement already exists. Reference the original trace.");
        if (comparison === "near" && !t.reason?.trim())
          throw Error("Nearby work requires a recorded reason.");
      }
    }
  }
}
export function trace(kind: Item["kind"], name: string, points: Point[], unit: Unit = "ft"): Trace {
  return {
    id: crypto.randomUUID(),
    kind,
    name,
    points,
    unit,
    holes: [],
    material: "",
    depth: 0,
    doors: 0,
  };
}
export const rect = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
export function seed(project: Project, s: Sheet) {
  s.scale = evidence(
    binding(project, s),
    {
      text: "40 ft",
      unit: "ft",
      points: [
        { x: 180, y: 140 },
        { x: 1140, y: 140 },
      ],
    },
    {
      text: "30 ft",
      unit: "ft",
      points: [
        { x: 180, y: 140 },
        { x: 180, y: 860 },
      ],
    },
  );
  const slab = trace("area", "Floor slab", rect(180, 140, 960, 720));
  slab.holes = [rect(564, 428, 192, 144)];
  slab.depth = 0.1524;
  slab.doors = 6;
  const lights = trace(
    "count",
    "Light fixtures",
    [260, 380, 740].flatMap((y) => [300, 540, 780, 1020].map((x) => ({ x, y }))),
  );
  s.items = [slab, lights];
}
