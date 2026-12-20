import test from "node:test";
import assert from "node:assert/strict";
import { duplicate } from "../src/duplicates.ts";

const p = (x, y) => ({ x, y });
const item = (kind, points, extra = {}) => ({
  id: "a",
  name: "Wall",
  material: "Concrete",
  kind,
  points,
  holes: [],
  unit: "ft",
  depth: 0,
  ...extra,
});

test("same scope and reversed paths", () => {
  const a = item("polyline", [p(0, 0), p(10, 0), p(10, 10)]);
  assert.equal(
    duplicate(a, item("polyline", [...a.points].reverse(), { name: " WALL ", material: " concrete " })),
    "exact",
  );
  assert.equal(duplicate(a, { ...a, material: "Steel" }), null);
  assert.equal(duplicate(a, { ...a, name: "Other" }), null);
  assert.equal(duplicate(a, { ...a, kind: "length" }), null);
});

test("polygon rotation and reversal ignore deductions", () => {
  const a = item("area", [p(0, 0), p(20, 0), p(20, 20), p(0, 20)]);
  const b = item("area", [p(20, 20), p(20, 0), p(0, 0), p(0, 20)], { holes: [[p(2, 2), p(4, 2), p(4, 4)]] });
  assert.equal(duplicate(a, b), "exact");
  assert.equal(duplicate(a, { ...b, points: b.points.map(({ x, y }) => p(x + 2, y)) }), "near");
  assert.equal(duplicate(a, { ...b, points: b.points.map(({ x, y }) => p(x + 4, y)) }), null);
});

test("counts identify unordered repeats and adjacent placements for review", () => {
  const a = item("count", [p(0, 0), p(10, 0)]);
  assert.equal(duplicate(a, item("count", [p(10, 0), p(0, 0)])), "exact");
  assert.equal(duplicate(a, item("count", [p(10, 0), p(30, 0)])), "near");
  assert.equal(duplicate(a, item("count", [p(3, 0)])), "near");
  assert.equal(duplicate(a, item("count", [p(4, 0)])), null);
});

test("partial shared collinear segments are reviewable", () => {
  const a = item("polyline", [p(0, 0), p(20, 0)]);
  assert.equal(duplicate(a, item("polyline", [p(10, 0), p(30, 0)])), "near");
  assert.equal(duplicate(a, item("polyline", [p(20, 0), p(30, 0)])), null);
  assert.equal(duplicate(a, item("polyline", [p(10, -10), p(10, 10)])), null);
});

test("invalid geometry is ignored", () => {
  assert.equal(duplicate(item("count", []), item("count", [])), null);
  assert.equal(duplicate(item("count", [p(NaN, 0)]), item("count", [p(0, 0)])), null);
});
