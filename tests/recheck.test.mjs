import test from "node:test";
import assert from "node:assert/strict";
import { binding, evidence, validate, verification, rect } from "../src/project.ts";

const p = (x, y) => ({ x, y });
const ref = (text, a, b) => ({ text, unit: "m", points: [a, b] });
function fixture(check = ref("6 m", p(20, 40), p(80, 40))) {
  const s = { page: 1, width: 500, height: 500, transform: "v1", label: "A1", zones: [], items: [] };
  const project = {
    version: 1,
    id: "p",
    label: "Project",
    hash: "a".repeat(64),
    revision: "r1",
    sheets: { 1: s },
    events: [],
  };
  s.scale = evidence(binding(project, s), ref("6 m", p(20, 20), p(80, 20)), check);
  s.items = [
    {
      id: "slab",
      name: "Slab",
      kind: "volume",
      unit: "m",
      points: rect(100, 100, 60, 40),
      holes: [],
      depth: 0.15,
      doors: 0,
      material: "",
    },
  ];
  return { project, s };
}

test("near-copy checks are rejected in both modes, including reversed and slightly tilted copies", () => {
  for (const check of [
    ref("6 m", p(20, 21), p(80, 21)),
    ref("6 m", p(80, 22), p(20, 22)),
    ref("6 m", p(20, 20), p(80, 22)),
  ]) {
    const { project } = fixture(check);
    assert.throws(() => validate(project, true), /another dimension/i);
    assert.throws(() => validate(project), /another dimension/i);
  }
});

test("independent perpendicular check sharing an endpoint is valid", () => {
  const { project } = fixture(ref("4 m", p(20, 20), p(20, 60)));
  validate(project, true);
  validate(project);
});

test("failed check may be saved in working mode but cannot be approved", () => {
  const { project, s } = fixture(ref("8 m", p(20, 40), p(80, 40)));
  assert.equal(verification(s.scale).pass, false);
  validate(project, true);
  assert.throws(() => validate(project), /scale check failed/i);
});

test("missing check permits work but blocks strict approval of scaled traces", () => {
  const { project, s } = fixture();
  delete s.scale.check;
  validate(project, true);
  assert.throws(() => validate(project), /verify scale/i);
});

test("unscaled counts remain approvable without calibration", () => {
  const { project, s } = fixture();
  delete s.scale;
  s.items = [{ ...s.items[0], kind: "count", points: [p(100, 100), p(120, 100)] }];
  validate(project);
  s.items[0].points = [p(100, 100), p(102, 100)];
  assert.throws(() => validate(project, true), /nearby count/i);
  s.items[0].reason = "Two separate fixtures";
  validate(project);
});

test("working mode still rejects tampered primary and stale source", () => {
  for (const change of [
    (s) => (s.scale.ratio *= 2),
    (s) => (s.scale.source += "x"),
    (s) => (s.scale.primary.text = "12 m"),
  ]) {
    const { project, s } = fixture();
    change(s);
    assert.throws(() => validate(project, true));
  }
});
