import test from "node:test";
import assert from "node:assert/strict";
import { binding, evidence, validate, verification, output, rect } from "../src/project.ts";

const p = (x, y) => ({ x, y });
const ref = (text, a, b, unit = "m") => ({ text, unit, points: [a, b] });
const trace = (kind, points, extra = {}) => ({
  id: "t",
  name: "Slab",
  kind,
  points,
  holes: [],
  unit: "m",
  depth: 0.15,
  doors: 0,
  material: "Concrete",
  ...extra,
});
function fixture() {
  const s = { page: 1, width: 500, height: 500, transform: "upright-v1", label: "A1", zones: [], items: [] };
  const project = {
    version: 1,
    id: "p",
    label: "Project",
    hash: "a".repeat(64),
    revision: "r1",
    sheets: { 1: s },
    events: [],
  };
  return { project, s };
}
function calibrated() {
  const f = fixture();
  f.s.scale = evidence(
    binding(f.project, f.s),
    ref("6 m", p(20, 20), p(80, 20)),
    ref("4 m", p(20, 30), p(20, 70)),
  );
  return f;
}
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

test("metric slab and independent rotated references remain consistent", () => {
  const { project, s } = calibrated();
  s.items = [trace("volume", rect(100, 100, 60, 40))];
  validate(project);
  close(output(s, s.items[0]).value, 3.6);
  close(verification(s.scale).percent, 0);
  const original = s.scale;
  s.scale = evidence(binding(project, s), ref("6 m", p(80, 20), p(20, 20)), ref("4 m", p(20, 70), p(20, 30)));
  validate(project);
  close(s.scale.ratio, original.ratio);
  close(output(s, s.items[0]).value, 3.6);
});

test("primary evidence cannot be altered independently", () => {
  for (const mutate of [
    (e) => (e.ratio *= 2),
    (e) => (e.knownMetres *= 2),
    (e) => (e.primary.text = "12 m"),
    (e) => (e.reference = [p(20, 20), p(90, 20)]),
    (e) => (e.source += "stale"),
    (e) => (e.primary.points[0] = p(-1, 20)),
    (e) => (e.tolerance = Infinity),
    (e) => (e.tolerance = -1),
    (e) => (e.version = 2),
  ]) {
    const { project, s } = calibrated();
    // Break the shared reference array before mutating independently.
    s.scale = structuredClone(s.scale);
    mutate(s.scale);
    assert.throws(() => validate(project));
  }
});

test("source binding includes revision, sheet transform and dimensions", () => {
  for (const mutate of [
    (p) => (p.revision = "r2"),
    (p) => (p.hash = "b".repeat(64)),
    (p) => (p.sheets[1].transform = "rotated"),
    (p) => (p.sheets[1].width = 501),
  ]) {
    const { project } = calibrated();
    mutate(project);
    assert.throws(() => validate(project));
  }
});

test("check references must be independent, on sheet and valid", () => {
  for (const check of [
    ref("4 m", p(20, 20), p(60, 20)),
    ref("4 m", p(20, 30), p(20, 30)),
    ref("4 m", p(20, 30), p(20, 600)),
    ref("-4 m", p(20, 30), p(20, 70)),
  ]) {
    const { project, s } = calibrated();
    s.scale.check = check;
    assert.throws(() => validate(project));
  }
});

test("check disagreement is exposed and must prevent approval", () => {
  const { project, s } = calibrated();
  s.scale.check.text = "8 m";
  assert.equal(verification(s.scale).pass, false);
  assert.throws(() => validate(project));
});

test("count does not require calibration, duplicate IDs are rejected", () => {
  const { project, s } = fixture();
  s.items = [trace("count", [p(100, 100)], { name: "Lights" })];
  validate(project);
  close(output(s, s.items[0]).value, 1);
  s.items.push(trace("count", [p(200, 200)], { name: "Other" }));
  assert.throws(() => validate(project));
});

test("region calibration is bound to its exact box and strictly contains references", () => {
  const { project, s } = fixture();
  const z = { id: "detail", name: "Detail", a: p(100, 100), b: p(300, 300) };
  s.zones = [z];
  z.scale = evidence(
    binding(project, s, z.id),
    ref("10 m", p(120, 120), p(220, 120)),
    ref("10 m", p(120, 140), p(120, 240)),
  );
  validate(project);
  z.b = p(310, 300);
  assert.throws(() => validate(project));
  z.b = p(300, 300);
  z.scale = evidence(binding(project, s, z.id), ref("10 m", p(100, 120), p(200, 120)));
  assert.throws(() => validate(project));
});

test("region references and trace geometry cannot leave sheet or cross scale boundaries", () => {
  const { project, s } = calibrated();
  const z = { id: "detail", name: "Detail", a: p(100, 100), b: p(300, 300) };
  s.zones = [z];
  z.scale = evidence(binding(project, s, z.id), ref("10 m", p(120, 120), p(220, 120)));
  validate(project);
  s.items = [trace("polyline", [p(80, 150), p(150, 150)])];
  assert.throws(() => validate(project));
  s.items = [trace("count", [p(501, 20)])];
  assert.throws(() => validate(project));
});
