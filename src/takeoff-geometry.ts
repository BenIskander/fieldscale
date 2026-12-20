import type { Item, Measure, Point, Scale, TakePage, Zone } from "./takeoff-types.js";

// A paper point is 1/72 of an inch on the upright crop. Keep scale and
// geometry calculations unrounded, including deductions and formula inputs.
const metresPerPoint = 0.0254 / 72;
const epsilon = 1e-7; // paper points, for nearly coincident drawing edges
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const positive = (n: number) => Number.isFinite(n) && n > 0;
const fmt = (value: number) => Number(value.toPrecision(6)).toString();
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const dot = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.x - a.x) + (b.y - a.y) * (c.y - a.y);
const next = (ring: Point[], i: number) => ring[(i + 1) % ring.length];

function checkPoint(p: Point) {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) throw Error("Use valid drawing points.");
}

export function calibration(a: Point, b: Point, knownMetres: number): number {
  checkPoint(a);
  checkPoint(b);
  const baseline = distance(a, b);
  if (baseline < 1) throw Error("Choose reference points at least 1 paper point apart.");
  const ratio = knownMetres / (baseline * metresPerPoint);
  if (!positive(knownMetres) || !positive(ratio)) throw Error("Enter a positive known distance.");
  return ratio;
}

function checkScale({ ratio, reference, knownMetres }: Scale) {
  if (!positive(ratio)) throw Error("Enter a positive scale ratio.");
  if (!Array.isArray(reference) || reference.length !== 2 || knownMetres === undefined)
    throw Error("Calibration needs two reference points and a known distance.");
  const expected = calibration(reference[0], reference[1], knownMetres);
  if (Math.abs(ratio - expected) > expected * 1e-10)
    throw Error("The scale does not match the known distance. Calibrate again.");
}

// Segment contact includes a shared end, tangency and collinear overlap.
function side(a: Point, b: Point, c: Point) {
  const v = cross(a, b, c);
  return Math.abs(v) <= epsilon * (Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) ? 0 : Math.sign(v);
}

function contact(a: Point, b: Point, c: Point, d: Point) {
  if (
    Math.min(a.x, b.x) > Math.max(c.x, d.x) + epsilon ||
    Math.min(c.x, d.x) > Math.max(a.x, b.x) + epsilon ||
    Math.min(a.y, b.y) > Math.max(c.y, d.y) + epsilon ||
    Math.min(c.y, d.y) > Math.max(a.y, b.y) + epsilon
  )
    return false;
  return side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0;
}

function intersects(path: Point[], closed: boolean, ring: Point[]) {
  for (let i = 0; i < path.length - (closed ? 0 : 1); i++)
    for (let j = 0; j < ring.length; j++)
      if (contact(path[i], next(path, i), ring[j], next(ring, j))) return true;
  return false;
}

// Use after testing for edge contact. A half-open ray counts a shared vertex once.
function inside(p: Point, ring: Point[]) {
  let result = false;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = next(ring, i);
    const startsBelow = a.y > p.y,
      endsBelow = b.y > p.y;
    if (startsBelow === endsBelow) continue;
    const determinant = cross(a, b, p);
    if (endsBelow ? determinant > 0 : determinant < 0) result = !result;
  }
  return result;
}

function bounds({ a, b }: Zone) {
  checkPoint(a);
  checkPoint(b);
  const left = Math.min(a.x, b.x),
    right = Math.max(a.x, b.x),
    top = Math.min(a.y, b.y),
    bottom = Math.max(a.y, b.y);
  if (right - left <= epsilon || bottom - top <= epsilon)
    throw Error("Draw a viewport with positive width and height.");
  const ring = [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
  return { left, right, top, bottom, ring };
}

export function validateZones(zones: Zone[]): void {
  const boxes = zones.map(bounds);
  for (const [i, zone] of zones.entries()) {
    const { left, right, top, bottom } = boxes[i];
    for (let j = 0; j < i; j++) {
      const other = boxes[j];
      if (
        left <= other.right + epsilon &&
        right >= other.left - epsilon &&
        top <= other.bottom + epsilon &&
        bottom >= other.top - epsilon
      )
        throw Error("Scale viewports cannot overlap or touch. Leave a gap.");
    }
    checkScale(zone.scale);
    if (
      zone.scale.reference?.some(
        ({ x, y }) =>
          x <= left + epsilon || x >= right - epsilon || y <= top + epsilon || y >= bottom - epsilon,
      )
    )
      throw Error("Choose both calibration points strictly inside the selected viewport.");
  }
}

export function validateScales(page: TakePage): void {
  validateZones(page.zones);
  if (page.scale === undefined) return;
  checkScale(page.scale);
  const ref = page.scale.reference;
  if (
    ref &&
    page.zones.some((zone) => {
      const { ring } = bounds(zone);
      return intersects(ref, false, ring) || inside(ref[0], ring);
    })
  )
    throw Error("Keep the sheet calibration line outside all scale viewports.");
}

// Looking only at endpoints misses traversed and enclosed details. A diameter
// or radius represents the full disk, even when the two picks are outside.
function scope(page: TakePage, item: Item, closed: boolean) {
  const { kind, points } = item;
  const [a, b] = points;
  for (const zone of page.zones) {
    const { left, right, top, bottom, ring } = bounds(zone);
    if (kind === "radius" || kind === "diameter") {
      const { x, y } = kind === "radius" ? a : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const radius = distance(a, b) / (kind === "radius" ? 1 : 2);
      if (Math.min(x - left, right - x, y - top, bottom - y) > radius + epsilon) return zone;
      if (Math.hypot(Math.max(left - x, x - right, 0), Math.max(top - y, y - bottom, 0)) > radius + epsilon)
        continue;
    } else if (!intersects(points, closed, ring) && !(closed && inside(ring[0], points))) {
      if (inside(a, ring)) return zone;
      continue;
    }
    throw Error("Measurement touches, crosses or encloses a scale viewport boundary. Split it by scale.");
  }
}

function pathLength(points: Point[], closed: boolean) {
  let total = 0;
  for (let i = 0; i < points.length - (closed ? 0 : 1); i++) {
    const length = distance(points[i], next(points, i));
    if (length <= epsilon) throw Error("Use distinct points. Polygons close automatically.");
    total += length;
  }
  return total;
}

function polygon(points: Point[]) {
  if (points.length < 3) throw Error("Choose at least three polygon corners.");
  const perimeter = pathLength(points, true);
  let twiceArea = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = next(points, i),
      c = next(points, i + 1);
    if (side(a, b, c) === 0 && dot(b, a, c) > 0) throw Error("Polygon sides cannot double back.");
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue;
      if (contact(a, b, points[j], next(points, j)))
        throw Error("Polygon sides cannot cross or touch except at adjacent corners.");
    }
    // Translate to the first vertex to avoid subtracting large coordinates.
    twiceArea += cross(points[0], a, b);
  }
  if (Math.abs(twiceArea) <= epsilon * perimeter) throw Error("Draw a polygon with positive area.");
  return { area: Math.abs(twiceArea) / 2, perimeter };
}

function surface({ points, holes }: Item, factor: number) {
  const outer = polygon(points);
  const openings: Record<string, number> = {};
  let cuts = 0,
    edge = outer.perimeter;
  for (const [i, hole] of holes.entries()) {
    const inner = polygon(hole);
    if (intersects(hole, true, points) || !inside(hole[0], points))
      throw Error("Each deduction must stay strictly inside the measured area.");
    for (let j = 0; j < i; j++) {
      const other = holes[j];
      if (intersects(hole, true, other) || inside(hole[0], other) || inside(other[0], hole))
        throw Error("Deductions cannot overlap, touch or contain one another.");
    }
    openings["openingArea" + i] = inner.area * factor ** 2;
    openings["openingEdge" + i] = inner.perimeter * factor;
    cuts += inner.area;
    edge += inner.perimeter;
  }
  const square = factor * factor;
  if (outer.area <= cuts) throw Error("Deductions must leave a positive area.");
  return {
    area: (outer.area - cuts) * square,
    gross: outer.area * square,
    deduction: cuts * square,
    outerPerimeter: outer.perimeter * factor,
    innerPerimeter: (edge - outer.perimeter) * factor,
    totalPerimeter: edge * factor,
    ...openings,
  };
}

export function measure(page: TakePage, item: Item): Measure {
  const { points, holes, kind, unit } = item;
  const closed = kind === "perimeter" || kind === "area" || kind === "volume";
  if (unit !== "ft" && unit !== "m") throw Error("Choose feet or metres.");
  if (points.length + holes.reduce((sum, hole) => sum + hole.length, 0) > 512)
    throw Error("Use at most 512 points per measurement, including deductions.");
  if (holes.length && kind !== "area" && kind !== "volume" && kind !== "perimeter")
    throw Error("Deductions apply only to areas and volumes.");
  const min = kind === "count" ? 1 : closed || kind === "angle" ? 3 : 2;
  const variable = closed || kind === "polyline" || kind === "count";
  if (variable ? points.length < min : points.length !== min)
    throw Error(`Choose ${variable ? "at least" : "exactly"} ${min} point${min > 1 ? "s" : ""} for ${kind}.`);
  for (const path of [points, ...holes]) for (const p of path) checkPoint(p);
  validateScales(page);
  let scale = "Scale independent";
  const result = (value: number, label: string, vars: Record<string, number>, detail = ""): Measure => {
    if (!positive(value) || !Object.values(vars).every(Number.isFinite))
      throw Error("Measurement out of range. Check dimensions and scale.");
    return { value, unit: label, vars: { base: value, ...vars }, detail, scale };
  };
  if (kind === "count") {
    // A dense count may have hundreds of picks. Sweep a copy so checking
    // for duplicates preserves the estimator's placement order.
    const sorted = [...points].sort((a, b) => a.x - b.x);
    for (let i = 0; i < sorted.length; i++)
      for (let j = i + 1; j < sorted.length && sorted[j].x - sorted[i].x <= epsilon; j++)
        if (Math.abs(sorted[j].y - sorted[i].y) <= epsilon && distance(sorted[i], sorted[j]) <= epsilon)
          throw Error("Choose distinct count locations.");
    return result(points.length, "ea", { count: points.length });
  }
  const [a, b, c] = points;
  const zone = scope(page, item, closed);
  if (kind === "angle") {
    pathLength(points, false);
    const angle = (Math.atan2(Math.abs(cross(b, a, c)), dot(b, a, c)) * 180) / Math.PI;
    if (!angle) throw Error("Choose two distinct directions from the middle point.");
    return result(angle, "°", { angle });
  }

  const size = zone?.scale ?? page.scale;
  if (!size) throw Error("Uncalibrated. Set the sheet scale or use a calibrated viewport.");
  scale = `${zone?.name ?? "Sheet"} · ${size.name} (1:${fmt(size.ratio)})`;
  const factor = unit === "ft" ? size.ratio / (72 * 12) : size.ratio * metresPerPoint;
  if (closed) {
    const metrics = surface(item, factor);
    const { area, totalPerimeter, gross, deduction } = metrics;
    if (kind === "perimeter") {
      if (!item.boundary || !["outer", "inner", "total"].includes(item.boundary))
        throw Error("Choose the outer, inner or total boundary.");
      const edges = {
        outer: metrics.outerPerimeter,
        inner: metrics.innerPerimeter,
        total: metrics.totalPerimeter,
      };
      return result(edges[item.boundary], unit, metrics, item.boundary + " edge");
    }
    const net = `${fmt(gross)} − ${fmt(deduction)} = ${fmt(area)} ${unit}²`;
    if (kind === "area")
      return result(area, `${unit}²`, metrics, `${net} · ${fmt(totalPerimeter)} ${unit} edge`);
    const depth = item.depth / (unit === "ft" ? 0.3048 : 1);
    if (!positive(item.depth) || !positive(depth)) throw Error("Enter a positive depth or thickness.");
    const volume = area * depth;
    return result(volume, `${unit}³`, { ...metrics, depth, volume }, `${net} · ${fmt(depth)} ${unit} deep`);
  }
  if (kind === "polyline") {
    for (let i = 1; i + 1 < points.length; i++) {
      const before = points[i - 1],
        pivot = points[i],
        after = points[i + 1];
      if (side(before, pivot, after) === 0 && dot(pivot, before, after) > 0)
        throw Error("Runs cannot double back.");
      for (let j = 0; j + 1 < i; j++) {
        if (contact(points[j], points[j + 1], pivot, after))
          throw Error("Separate crossing or touching runs.");
      }
    }
  }
  const length = pathLength(points, false) * factor;
  switch (kind) {
    case "length":
    case "polyline":
      return result(length, unit, { length });
    case "radius":
    case "diameter": {
      const radius = kind === "radius" ? length : length / 2;
      const diameter = radius * 2,
        circumference = Math.PI * diameter,
        area = Math.PI * radius * radius;
      return result(
        length,
        unit,
        { radius, diameter, circumference, area },
        `R ${fmt(radius)} · Ø ${fmt(diameter)} ${unit}`,
      );
    }
    case "slope": {
      const run = length,
        rise = item.depth / (unit === "ft" ? 0.3048 : 1);
      if (!positive(item.depth) || !positive(rise)) throw Error("Enter a positive vertical rise.");
      const pitch = 12 * (rise / run),
        slope = 100 * (rise / run),
        sloped = Math.hypot(run, rise);
      return result(
        sloped,
        unit,
        { run, rise, pitch, slope, length: sloped },
        `${fmt(run)} ${unit} run · ${fmt(rise)} ${unit} rise · ${fmt(slope)}% · ${fmt(pitch)}:12 pitch`,
      );
    }
    default:
      throw Error("Unsupported measurement tool.");
  }
}
