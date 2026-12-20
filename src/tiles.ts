import { validateNeedle } from "./symbol-match.ts";
import type { Ink, Match, MatchSettings, Region } from "./symbol-types.ts";

const core = 1200;
const tileLimit = 4096;
const pixelLimit = 6_000_000;

/** Overlapping, clipped search buffers. Origins retain the matcher's three-pixel scan grid. */
export function tiles(width: number, height: number, needle: Ink, settings: MatchSettings): Region[] {
  validateNeedle(needle);
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    Math.ceil(width / core) * Math.ceil(height / core) > tileLimit
  )
    throw Error("Invalid or oversized search page.");
  const { threshold, angles, scales } = settings;
  if (
    !Number.isFinite(threshold) ||
    threshold < 0.5 ||
    threshold > 1 ||
    !Array.isArray(angles) ||
    !angles.length ||
    angles.length > 8 ||
    angles.some((a) => !Number.isFinite(a) || Math.abs(a) > 360) ||
    !Array.isArray(scales) ||
    !scales.length ||
    scales.length > 11 ||
    scales.some((s) => !Number.isFinite(s) || s < 0.5 || s > 1.25)
  )
    throw Error("Invalid visual search settings.");
  // A rotated rectangle fits within its diagonal. Extra pixels cover smoothing
  // and the matcher grid. Round outward to maintain the global sampling phase.
  const pad = Math.ceil((Math.hypot(needle.width, needle.height) * Math.max(...scales) + 6) / 3) * 3;
  const result: Region[] = [];
  for (let y = 0; y < height; y += core)
    for (let x = 0; x < width; x += core) {
      const left = Math.max(0, Math.floor((x - pad) / 3) * 3);
      const top = Math.max(0, Math.floor((y - pad) / 3) * 3);
      const right = Math.min(width, x + core + pad),
        bottom = Math.min(height, y + core + pad);
      const region = { x: left, y: top, width: right - left, height: bottom - top };
      if (region.width * region.height > pixelLimit) throw Error("Search tile exceeds matcher limit.");
      result.push(region);
    }
  return result;
}

const cx = (m: Match) => m.x + m.width / 2;
const cy = (m: Match) => m.y + m.height / 2;
// Match the native matcher's center tolerance across poses and tile seams.
function samePlace(a: Match, b: Match) {
  return (
    Math.abs(cx(a) - cx(b)) < 0.18 * (a.width + b.width) &&
    Math.abs(cy(a) - cy(b)) < 0.18 * (a.height + b.height)
  );
}

/** Deterministic non-maximum suppression of global-pixel candidates. */
export function mergeHits(hits: Match[]): Match[] {
  if (hits.length > 100_000) throw Error("Too many visual search candidates. Narrow the search.");
  if (
    hits.some(
      (h) =>
        ![h.x, h.y, h.width, h.height, h.score, h.angle, h.scale].every(Number.isFinite) ||
        h.width <= 0 ||
        h.height <= 0 ||
        h.score < 0 ||
        h.score > 1 ||
        h.scale <= 0,
    )
  )
    throw Error("Invalid visual search candidate.");
  const sorted = [...hits].sort(
    (a, b) =>
      b.score - a.score ||
      Math.abs(a.scale - 1) - Math.abs(b.scale - 1) ||
      Math.abs(a.angle) - Math.abs(b.angle) ||
      a.y - b.y ||
      a.x - b.x ||
      a.angle - b.angle ||
      a.scale - b.scale,
  );
  if (!sorted.length) return [];
  // A neighboring bucket always contains any candidate satisfying samePlace.
  const size = sorted.reduce((n, h) => Math.max(n, h.width, h.height), 0) * 0.36;
  const buckets = new Map<string, Match[]>(),
    kept: Match[] = [];
  for (const hit of sorted) {
    const x = Math.floor(cx(hit) / size),
      y = Math.floor(cy(hit) / size);
    let found = false;
    for (let j = y - 1; j <= y + 1 && !found; j++)
      for (let i = x - 1; i <= x + 1; i++) {
        if (buckets.get(i + ":" + j)?.some((prior) => samePlace(hit, prior))) {
          found = true;
          break;
        }
      }
    if (found) continue;
    kept.push({ ...hit });
    const key = x + ":" + y,
      bucket = buckets.get(key) ?? [];
    bucket.push(hit);
    buckets.set(key, bucket);
    if (kept.length > 3000) throw Error("Too many similar regions. Narrow the search.");
  }
  return kept;
}
