import test from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../tools/field-validation.mjs";

const box = (x, y = 0, w = 10, h = 10) => [x, y, w, h];
const cls = (id, installed = [], excluded = [], baseline = [], learned = []) => ({
  id,
  installed,
  excluded,
  baseline,
  learned,
});
const sheet = (id, classes) => ({ id, classes });
const project = (id, family, sheets) => ({ id, family, sheets });
const data = (...projects) => ({ projects, trials: [] });
const one = (c) => data(project("p1", "f1", [sheet("s1", [c])]));
const metrics = (result, which, expected) => {
  for (const [key, value] of Object.entries(expected)) {
    if (typeof value === "number")
      assert.ok(
        Math.abs(result[which][key] - value) < 1e-9,
        which + "." + key + ": " + result[which][key] + " != " + value,
      );
    else assert.equal(result[which][key], value, which + "." + key);
  }
};

test("maximum one-to-one matching avoids a greedy assignment loss", () => {
  // Prediction x=2 can match either target. Prediction x=0 can only match target x=0.
  const result = evaluate(one(cls("outlet", [box(0), box(4)], [], [box(2), box(0)], [box(0), box(2)])));
  for (const which of ["baseline", "learned"])
    metrics(result, which, { tp: 2, fp: 0, fn: 0, precision: 1, recall: 1, f1: 1, leaked: 0 });
});

test("IoU at one half is accepted; below half is rejected", () => {
  const result = evaluate(one(cls("outlet", [box(0, 0, 6, 6)], [], [box(2, 0, 6, 6)], [box(2.01, 0, 6, 6)])));
  metrics(result, "baseline", { tp: 1, fp: 0, fn: 0 });
  metrics(result, "learned", { tp: 0, fp: 1, fn: 1 });
});

test("duplicate predictions cannot claim the same installed target twice", () => {
  const result = evaluate(one(cls("outlet", [box(0)], [], [box(0), box(0), box(0)], [box(0)])));
  metrics(result, "baseline", { tp: 1, fp: 2, fn: 0, precision: 1 / 3, recall: 1, f1: 0.5 });
  metrics(result, "learned", { tp: 1, fp: 0, fn: 0, precision: 1, recall: 1, f1: 1 });
});

test("leakage counts excluded targets once despite repeated predictions", () => {
  const result = evaluate(
    one(cls("outlet", [box(0)], [box(30), box(60)], [box(0), box(30), box(30), box(30)], [box(0), box(60)])),
  );
  metrics(result, "baseline", { tp: 1, fp: 3, fn: 0, leaked: 1, excluded: 2, leakage: 0.5 });
  metrics(result, "learned", { tp: 1, fp: 1, fn: 0, leaked: 1, excluded: 2, leakage: 0.5 });
});

test("matches never cross sheet, class or project boundaries", () => {
  const result = evaluate(
    data(
      project("p1", "f1", [
        sheet("s1", [cls("outlet", [box(0)], [], [], []), cls("light", [], [], [box(0)], [box(0)])]),
        sheet("s2", [cls("outlet", [], [], [box(0)], [box(0)])]),
      ]),
      project("p2", "f2", [sheet("s1", [cls("outlet", [], [], [box(0)], [box(0)])])]),
    ),
  );
  for (const which of ["baseline", "learned"])
    metrics(result, which, { tp: 0, fp: 3, fn: 1, leaked: 0, precision: 0, recall: 0, f1: 0 });
});

test("empty sheets keep undefined denominators explicit", () => {
  const result = evaluate(one(cls("outlet")));
  for (const which of ["baseline", "learned"])
    metrics(result, which, {
      tp: 0,
      fp: 0,
      fn: 0,
      leaked: 0,
      excluded: 0,
      precision: null,
      recall: null,
      f1: null,
      leakage: null,
    });
  assert.equal(result.eligible, false);
});

test("rejects malformed input and duplicate identifiers", () => {
  const bad = [
    null,
    {},
    { projects: [], trials: null },
    data(project("p", "f", [sheet("s", [cls("c")])]), project("p", "g", [sheet("s2", [cls("c")])])),
    data(project("p", "f", [sheet("s", [cls("c")]), sheet("s", [cls("d")])])),
    data(project("p", "f", [sheet("s", [cls("c"), cls("c")])])),
    data(project("", "f", [sheet("s", [cls("c")])])),
    data(project("p", "f", [sheet("", [cls("c")])])),
    one(cls("")),
    one(cls("c", [box(0), box(0)])),
    one(cls("c", [], [box(0), box(0)])),
    one(cls("c", [box(0)], [box(0)])),
  ];
  for (const d of bad) assert.throws(() => evaluate(d), JSON.stringify(d));
  for (const b of [
    [0, 0, 0, 10],
    [0, 0, -1, 10],
    [0, 0, 10],
    [0, 0, 10, NaN],
    [Infinity, 0, 10, 10],
    ["0", 0, 10, 10],
  ])
    for (const key of ["installed", "excluded", "baseline", "learned"]) {
      const c = cls("outlet");
      c[key] = [b];
      assert.throws(() => evaluate(one(c)), key + ": " + String(b));
    }
});

const trial = (extra = {}) => ({
  project: "p1",
  sheet: "s1",
  class: "outlet",
  reviewer: "r1",
  order: ["manual", "baseline", "learned"],
  manual: { seconds: 20, count: 0 },
  baseline: { seconds: 10, count: 1 },
  learned: { seconds: 12, count: 0 },
  ...extra,
});

test("human trials preserve corrections, order and time savings", () => {
  const d = one(cls("outlet", [box(0)]));
  d.trials = [
    trial(),
    trial({
      reviewer: "r2",
      order: ["learned", "manual", "baseline"],
      manual: { seconds: 40, count: 1 },
      baseline: { seconds: 20, count: 2 },
      learned: { seconds: 18, count: 1 },
    }),
  ];
  const t = evaluate(d).trials;
  assert.equal(t.tasks, 2);
  assert.equal(t.reviewers, 2);
  assert.deepEqual(
    t.results.find((r) => r.method === "manual"),
    {
      method: "manual",
      medianSeconds: 30,
      meanAbsoluteError: 0.5,
      positions: [1, 1, 0],
      timeSavedFraction: 0,
    },
  );
  assert.deepEqual(
    t.results.find((r) => r.method === "baseline"),
    {
      method: "baseline",
      medianSeconds: 15,
      meanAbsoluteError: 0.5,
      positions: [0, 1, 1],
      timeSavedFraction: 0.5,
    },
  );
  assert.deepEqual(
    t.results.find((r) => r.method === "learned"),
    {
      method: "learned",
      medianSeconds: 15,
      meanAbsoluteError: 0.5,
      positions: [1, 0, 1],
      timeSavedFraction: 0.5,
    },
  );
  assert.deepEqual(
    t.details.find((r) => r.reviewer === "r1" && r.method === "learned"),
    {
      reviewer: "r1",
      project: "p1",
      sheet: "s1",
      class: "outlet",
      method: "learned",
      position: 3,
      expected: 1,
      seconds: 12,
      corrected: 0,
      absoluteError: 1,
      relativeError: 1,
    },
  );
});

test("zero reference and absent trials preserve undefined ratios", () => {
  const d = one(cls("outlet"));
  const empty = evaluate(d).trials;
  assert.equal(empty.tasks, 0);
  assert.ok(
    empty.results.every(
      (r) => r.medianSeconds === null && r.meanAbsoluteError === null && r.timeSavedFraction === null,
    ),
  );
  d.trials = [trial()];
  const detail = evaluate(d).trials.details;
  assert.ok(detail.every((r) => r.expected === 0 && r.relativeError === null));
  assert.equal(detail.find((r) => r.method === "baseline").absoluteError, 1);
});

test("rejects duplicate or unlinked trials and invalid timing/order/counts", () => {
  const d = one(cls("outlet", [box(0)]));
  for (const trials of [
    [trial(), trial()],
    [trial({ sheet: "missing" })],
    [trial({ order: ["manual", "manual", "learned"] })],
    [trial({ manual: { seconds: 0, count: 1 } })],
    [trial({ learned: { seconds: 10, count: -1 } })],
    [trial({ baseline: { seconds: Infinity, count: 1 } })],
  ])
    assert.throws(() => evaluate({ ...d, trials }));
});
