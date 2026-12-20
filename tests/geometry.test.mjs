import test from "node:test";
import assert from "node:assert/strict";
import { calibration, measure, validateScales } from "../src/takeoff-geometry.ts";

const p = (x, y) => ({ x, y });
const rect = (x, y, w, h) => [p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h)];
// At 1:864, one paper point represents one foot.
const scale = { name: "Sheet", ratio: 864, reference: [p(0, 0), p(10, 0)], knownMetres: 3.048 };
const page = { scale, zones: [], items: [] };
const item = (kind, points, extra = {}) => ({
  id: "test",
  name: "Test",
  kind,
  points,
  holes: [],
  unit: "ft",
  depth: 0.1524,
  material: "",
  ...extra,
});
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-8 * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);

test("calibration requires a complete consistent reference", () => {
  close(calibration(p(0, 0), p(10, 0), 3.048), 864);
  for (const invalid of [
    { ratio: 864, name: "Bare" },
    { ...scale, ratio: 432 },
    { ...scale, reference: [p(0, 0), p(0, 0)] },
    { ...scale, knownMetres: 0 },
  ])
    assert.throws(() => measure({ ...page, scale: invalid }, item("length", [p(0, 0), p(10, 0)])));
});

test("area and volume retain separate outer, inner and total boundaries", () => {
  for (const [width, net, inner] of [
    [8, 1152, 28],
    [10, 1140, 32],
  ]) {
    const shape = { holes: [rect(10, 10, width, 6)] };
    const area = measure(page, item("area", rect(0, 0, 40, 30), shape));
    for (const [key, value] of Object.entries({
      gross: 1200,
      area: net,
      deduction: 1200 - net,
      outerPerimeter: 140,
      innerPerimeter: inner,
      totalPerimeter: 140 + inner,
    }))
      close(area.vars[key], value);
    close(area.value, net);
    close(measure(page, item("volume", rect(0, 0, 40, 30), shape)).value, net / 2);
  }
});

test("perimeter explicitly selects a boundary", () => {
  const shape = { holes: [rect(10, 10, 8, 6)] };
  for (const [boundary, value] of [
    ["outer", 140],
    ["inner", 28],
    ["total", 168],
  ])
    close(measure(page, item("perimeter", rect(0, 0, 40, 30), { ...shape, boundary })).value, value);
  assert.throws(() => measure(page, item("perimeter", rect(0, 0, 40, 30), shape)));
});

test("open paths measure all segments and reject doubled-back edges", () => {
  close(measure(page, item("polyline", [p(0, 0), p(3, 0), p(3, 4)])).value, 7);
  for (const end of [4, 10])
    assert.throws(() => measure(page, item("polyline", [p(0, 0), p(10, 0), p(end, 0)])));
});

test("invalid polygons and cuts are rejected", () => {
  const outer = rect(0, 0, 40, 30);
  assert.throws(() => measure(page, item("area", [p(0, 0), p(10, 10), p(0, 10), p(10, 0)])));
  for (const holes of [
    [rect(0, 2, 4, 4)],
    [rect(38, 2, 4, 4)],
    [rect(50, 2, 4, 4)],
    [rect(2, 2, 5, 5), rect(7, 2, 5, 5)],
    [rect(2, 2, 5, 5), rect(5, 4, 5, 5)],
    [rect(2, 2, 8, 8), rect(3, 3, 2, 2)],
    [[p(2, 2), p(8, 8), p(2, 8), p(8, 2)]],
  ])
    assert.throws(() => measure(page, item("area", outer, { holes })));
  assert.throws(() => measure(page, item("area", [p(0, 0), p(10, 0), p(10, 10), p(5, 0), p(0, 10)])));
});

test("viewport crossings, tangencies and enclosures are rejected", () => {
  const zone = {
    id: "z",
    name: "Detail",
    a: p(10, 10),
    b: p(20, 20),
    scale: { ...scale, reference: [p(12, 12), p(16, 12)], knownMetres: 1.2192 },
  };
  const sheet = { ...page, scale: undefined, zones: [zone] };
  validateScales(sheet);
  close(measure(sheet, item("length", [p(12, 15), p(18, 15)])).value, 6);
  for (const [kind, points] of [
    ["length", [p(0, 15), p(30, 15)]],
    ["length", [p(0, 10), p(10, 10)]],
    ["area", rect(0, 0, 30, 30)],
    ["diameter", [p(0, 15), p(30, 15)]],
  ])
    assert.throws(() => measure(sheet, item(kind, points)));
  assert.throws(() =>
    validateScales({ ...sheet, zones: [zone, { ...zone, id: "z2", a: p(20, 10), b: p(30, 20) }] }),
  );
});

test("counts reject duplicates and metric volume uses metres", () => {
  close(measure({ zones: [], items: [] }, item("count", [p(0, 0), p(1, 1)])).value, 2);
  assert.throws(() => measure(page, item("count", [p(0, 0), p(0, 0)])));
  const result = measure(
    page,
    item("volume", rect(0, 0, 40, 30), { unit: "m", holes: [rect(10, 10, 8, 6)] }),
  );
  close(result.value, 1152 * 0.3048 ** 2 * 0.1524);
  assert.equal(result.unit, "m³");
});
