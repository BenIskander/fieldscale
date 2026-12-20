import assert from "node:assert/strict";
import test from "node:test";
import { parseLength } from "../src/dimension.ts";
import { duplicate } from "../src/duplicates.ts";
import { binding, evidence, output, rect, trace, validate, verification } from "../src/project.ts";
import { measure } from "../src/takeoff-geometry.ts";

const p = (x, y) => ({ x, y });
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)), `${actual} != ${expected}`);

function fixture() {
  const sheet = { page: 1, width: 500, height: 500, transform: "upright", label: "A1", zones: [], items: [] };
  const project = { version: 1, id: "fiction", label: "Fiction", hash: "a".repeat(64), revision: "R1", sheets: { 1: sheet }, events: [] };
  sheet.scale = evidence(binding(project, sheet),
    { points: [p(20, 20), p(120, 20)], text: "10 m", unit: "m" },
    { points: [p(20, 20), p(20, 100)], text: "8 m", unit: "m" });
  return { project, sheet };
}

test("full and partial retraces require duplicate review", () => {
  const { project, sheet } = fixture();
  const original = trace("polyline", "Wall", [p(100, 200), p(200, 200)], "m");
  const reversed = trace("polyline", "Wall", [p(200, 200), p(100, 200)], "m");
  const partial = trace("polyline", "Wall", [p(150, 200), p(250, 200)], "m");
  assert.equal(duplicate(original, reversed), "exact");
  assert.equal(duplicate(original, partial), "near");
  sheet.items = [original, reversed];
  assert.throws(() => validate(project), /already exists/i);
  sheet.items = [original, partial];
  assert.throws(() => validate(project), /recorded reason/i);
  partial.reason = "Separate layer confirmed";
  validate(project);
});

test("bow ties and doubled-back edges fail for outer rings and openings", () => {
  const { sheet } = fixture();
  const bow = [p(100, 100), p(140, 140), p(100, 140), p(140, 100)];
  const back = [p(100, 100), p(140, 100), p(120, 100), p(120, 140)];
  for (const points of [bow, back]) {
    assert.throws(() => measure(sheet, trace("area", "Invalid", points, "m")));
    const item = trace("area", "Invalid cut", rect(80, 80, 100, 100), "m");
    item.holes = [points];
    assert.throws(() => measure(sheet, item));
  }
});

test("metric slab uses physical thickness and independent dimensions", () => {
  const { project, sheet } = fixture();
  const slab = trace("volume", "Slab", rect(100, 150, 60, 40), "m");
  slab.depth = parseLength("150 mm", "m");
  sheet.items = [slab];
  validate(project);
  const measured = output(sheet, slab);
  assert.equal(measured.unit, "m³");
  close(measured.vars.area, 24);
  close(measured.value, 3.6);
  close(parseLength("10 ft 6½ in") / 0.0254, 126.5);
});

test("opening edits preserve outer boundary and separately calculate cut edges", () => {
  const { project, sheet } = fixture();
  const slab = trace("area", "Slab", rect(100, 150, 60, 40), "m");
  slab.depth = 0.15;
  slab.holes = [rect(110, 160, 8, 6)];
  sheet.items = [slab];
  validate(project);
  let v = output(sheet, slab).vars;
  close(v.area, 24 - 0.48);
  close(v.outerPerimeter, 20);
  close(v.innerPerimeter, 2.8);
  close(v.volume, (24 - 0.48) * 0.15);
  slab.holes = [rect(110, 160, 10, 6)];
  v = output(sheet, slab).vars;
  close(v.area, 24 - 0.6);
  close(v.outerPerimeter, 20);
  close(v.innerPerimeter, 3.2);
  close(v.totalPerimeter, 23.2);
});

test("independent check binds to revision and rejects failed or copied evidence", () => {
  const { project, sheet } = fixture();
  assert.equal(verification(sheet.scale).pass, true);
  sheet.items = [trace("area", "Slab", rect(100, 150, 60, 40), "m")];
  sheet.scale.check.text = "9 m";
  assert.equal(verification(sheet.scale).pass, false);
  validate(project, true);
  assert.throws(() => validate(project), /scale check failed/i);
  sheet.scale.check = { ...sheet.scale.primary, points: [p(20, 21), p(120, 21)] };
  assert.throws(() => validate(project, true), /another dimension/i);
  project.revision = "R2";
  assert.throws(() => validate(project, true), /stale calibration evidence/i);
});
