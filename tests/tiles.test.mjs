import test from "node:test";
import assert from "node:assert/strict";
import { tiles, mergeHits } from "../src/tiles.ts";
import { match } from "../src/symbol-match.ts";

const needle = { width: 12, height: 10, pixels: new Uint8Array(120) };
for (let y = 1; y < 9; y++)
  for (let x = 1; x < 11; x++)
    if (x === 2 || (y === 2 && x < 8) || (x === 7 && y > 4) || (y === 7 && x > 8))
      needle.pixels[y * 12 + x] = 255;
const settings = { threshold: 0.92, angles: [0, 90], scales: [1, 1.25] };
function transformed(angle, scale) {
  const r = (angle * Math.PI) / 180,
    c = Math.round(Math.cos(r) * 1e10) / 1e10,
    s = Math.round(Math.sin(r) * 1e10) / 1e10;
  const width = Math.round(scale * (Math.abs(c) * needle.width + Math.abs(s) * needle.height));
  const height = Math.round(scale * (Math.abs(c) * needle.height + Math.abs(s) * needle.width));
  const pixels = new Uint8Array(width * height);
  const get = (x, y) =>
    x >= 0 && y >= 0 && x < needle.width && y < needle.height ? needle.pixels[y * needle.width + x] : 0;
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const dx = (i + 0.5 - width / 2) / scale,
        dy = (j + 0.5 - height / 2) / scale;
      const x = c * dx + s * dy + (needle.width - 1) / 2,
        y = -s * dx + c * dy + (needle.height - 1) / 2;
      const u = Math.floor(x),
        v = Math.floor(y),
        fx = x - u,
        fy = y - v;
      pixels[j * width + i] = Math.round(
        (get(u, v) * (1 - fx) + get(u + 1, v) * fx) * (1 - fy) +
          (get(u, v + 1) * (1 - fx) + get(u + 1, v + 1) * fx) * fy,
      );
    }
  return { width, height, pixels };
}
function paste(page, x, y, patch) {
  for (let j = 0; j < patch.height; j++)
    for (let i = 0; i < patch.width; i++)
      page.pixels[(y + j) * page.width + x + i] = patch.pixels[j * patch.width + i];
}
function crop(page, r) {
  const pixels = new Uint8Array(r.width * r.height);
  for (let j = 0; j < r.height; j++)
    pixels.set(
      page.pixels.subarray((r.y + j) * page.width + r.x, (r.y + j) * page.width + r.x + r.width),
      j * r.width,
    );
  return { width: r.width, height: r.height, pixels };
}
test("bounded padded grid clips edges and keeps scan phase", () => {
  const regions = tiles(3601, 2401, needle, settings);
  assert.equal(regions.length, 12);
  for (const r of regions) {
    assert.equal(r.x % 3, 0);
    assert.equal(r.y % 3, 0);
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= 3601 && r.y + r.height <= 2401);
    assert.ok(r.width * r.height <= 6_000_000);
  }
  assert.throws(() => tiles(0, 100, needle, settings));
  assert.throws(() => tiles(1200 * 4097, 1200, needle, settings));
  assert.throws(() => tiles(100, 100, needle, { ...settings, scales: [Infinity] }));
});
test("tiled matching agrees with single pass across seams and a four-tile corner", () => {
  const page = { width: 1240, height: 1240, pixels: new Uint8Array(1240 * 1240) };
  for (const [x, y, angle, scale] of [
    [1180, 1160, 0, 1],
    [1194, 1160, 0, 1],
    [1195, 1195, 90, 1],
    [1217, 1217, 90, 1.25],
  ])
    paste(page, x, y, transformed(angle, scale));
  const single = match(needle, page, settings);
  const raw = tiles(page.width, page.height, needle, settings).flatMap((r) =>
    match(needle, crop(page, r), settings).map((h) => ({ ...h, x: h.x + r.x, y: h.y + r.y })),
  );
  const merged = mergeHits(raw);
  assert.equal(single.length, 4, JSON.stringify(single));
  assert.equal(merged.length, 4, JSON.stringify(merged));
  for (const s of single)
    assert.ok(
      merged.some(
        (m) =>
          Math.abs(s.x + s.width / 2 - m.x - m.width / 2) < 2 &&
          Math.abs(s.y + s.height / 2 - m.y - m.height / 2) < 2,
      ),
      JSON.stringify({ s, merged }),
    );
});
test("merge prefers strong poses without mutating inputs or merging neighboring symbols", () => {
  const h = { x: 100, y: 100, width: 12, height: 10, score: 0.9, angle: 0, scale: 1 };
  const hits = [
    h,
    { ...h, x: 99, y: 99, width: 14, height: 12, angle: 90, scale: 1.2, score: 0.99 },
    { ...h, x: 113, score: 0.95 },
  ];
  const before = structuredClone(hits);
  const result = mergeHits(hits);
  assert.deepEqual(hits, before);
  assert.equal(result.length, 2);
  assert.equal(result[0].score, 0.99);
  assert.throws(() => mergeHits([{ ...h, score: NaN }]));
});
