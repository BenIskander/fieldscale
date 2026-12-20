import type { Point } from "./takeoff-types.ts";
import type { Trace } from "./project.ts";

export type Registration = {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  error: number;
  pass: boolean;
};

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const finite = (p: Point) => p && Number.isFinite(p.x) && Number.isFinite(p.y);

function landmarks(points: Point[]) {
  if (points.length !== 3 || !points.every(finite)) throw Error("Choose three valid landmarks.");
  const [a, b, c] = points;
  const baseline = distance(a, b);
  if (baseline < 1 || !Number.isFinite(baseline)) throw Error("Separate the first two landmarks.");
  const height = Math.abs((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / baseline;
  if (
    !Number.isFinite(height) ||
    height <= Math.max(2, baseline * 0.05) ||
    distance(c, a) <= 2 ||
    distance(c, b) <= 2
  )
    throw Error("Choose a third landmark away from the first two and their line.");
  return baseline;
}

/** Map old upright paper coordinates into the incoming page. The third pair is held out. */
export function register(old: Point[], incoming: Point[]): Registration {
  landmarks(old);
  landmarks(incoming);
  const [p, q, r] = old,
    [u, v, w] = incoming;
  const x = q.x - p.x,
    y = q.y - p.y,
    X = v.x - u.x,
    Y = v.y - u.y;
  const denominator = x * x + y * y;
  const a = (X * x + Y * y) / denominator,
    b = (Y * x - X * y) / denominator;
  const c = -b,
    d = a;
  const e = u.x - a * p.x - c * p.y,
    f = u.y - b * p.x - d * p.y;
  const error = distance({ x: a * r.x + c * r.y + e, y: b * r.x + d * r.y + f }, w);
  if (![a, b, c, d, e, f, error].every(Number.isFinite) || Math.hypot(a, b) <= 0)
    throw Error("Invalid registration transform.");
  return { a, b, c, d, e, f, error, pass: error <= 2 };
}

export function transform(point: Point, matrix: Registration): Point {
  return {
    x: matrix.a * point.x + matrix.c * point.y + matrix.e,
    y: matrix.b * point.x + matrix.d * point.y + matrix.f,
  };
}

export function transformedTrace(t: Trace, matrix: Registration): Trace {
  return {
    ...structuredClone(t),
    points: t.points.map((p) => transform(p, matrix)),
    holes: t.holes.map((ring) => ring.map((p) => transform(p, matrix))),
  };
}

/** Render at the incoming canvas resolution using upright page-point coordinates. */
export function compare(
  old: HTMLCanvasElement,
  incoming: HTMLCanvasElement,
  oldWidth: number,
  incomingWidth: number,
  matrix: Registration,
  mode: "blend" | "changes" | "original",
  opacity: number,
): HTMLCanvasElement {
  if (
    ![oldWidth, incomingWidth, old.width, old.height, incoming.width, incoming.height].every(
      (n) => Number.isFinite(n) && n > 0,
    )
  )
    throw Error("Invalid page dimensions.");
  const canvas = document.createElement("canvas");
  canvas.width = incoming.width;
  canvas.height = incoming.height;
  const context = canvas.getContext("2d");
  if (!context) throw Error("Canvas is unavailable.");
  const alpha = Math.max(0, Math.min(1, Number.isFinite(opacity) ? opacity : 1));
  const oldScale = old.width / oldWidth,
    incomingScale = incoming.width / incomingWidth;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (mode === "blend") context.drawImage(incoming, 0, 0);
  const aligned = document.createElement("canvas");
  aligned.width = canvas.width;
  aligned.height = canvas.height;
  const ctx = aligned.getContext("2d", { willReadFrequently: mode === "changes" });
  if (!ctx) throw Error("Canvas is unavailable.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, aligned.width, aligned.height);
  const k = incomingScale / oldScale;
  ctx.setTransform(
    k * matrix.a,
    k * matrix.b,
    k * matrix.c,
    k * matrix.d,
    incomingScale * matrix.e,
    incomingScale * matrix.f,
  );
  ctx.drawImage(old, 0, 0);
  ctx.resetTransform();
  if (mode === "original") {
    context.drawImage(aligned, 0, 0);
    return canvas;
  }
  if (mode === "blend") {
    context.globalAlpha = alpha;
    context.drawImage(aligned, 0, 0);
    context.globalAlpha = 1;
    return canvas;
  }
  const prior = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const next = context.getImageData(0, 0, canvas.width, canvas.height);
  context.drawImage(incoming, 0, 0);
  const current = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < prior.data.length; i += 4) {
    const a = 1 - (0.2126 * prior.data[i] + 0.7152 * prior.data[i + 1] + 0.0722 * prior.data[i + 2]) / 255;
    const b =
      1 - (0.2126 * current.data[i] + 0.7152 * current.data[i + 1] + 0.0722 * current.data[i + 2]) / 255;
    const shared = Math.min(a, b),
      removed = Math.max(0, a - b) * alpha,
      added = Math.max(0, b - a) * alpha;
    next.data[i] = 255 * (1 - shared - removed - added) + 35 * shared + 36 * removed + 214 * added;
    next.data[i + 1] = 255 * (1 - shared - removed - added) + 35 * shared + 105 * removed + 65 * added;
    next.data[i + 2] = 255 * (1 - shared - removed - added) + 35 * shared + 205 * removed + 48 * added;
    next.data[i + 3] = 255;
  }
  context.putImageData(next, 0, 0);
  return canvas;
}
