import test from "node:test";
import assert from "node:assert/strict";
import { features, train, rank, valid } from "../src/learning.ts";

const source = "a".repeat(64),
  heldOut = "b".repeat(64);
const hit = (score, extra = {}) => ({
  x: 100,
  y: 200,
  width: 20,
  height: 16,
  score,
  angle: 0,
  scale: 1,
  ...extra,
});
const x = (score, extra) => features(hit(score, extra), 1000, 1000);
const example = (score, include, src = source) => ({ x: x(score), include, source: src });

test("features are bounded, geometry based and rotation wraps", () => {
  const f = x(0.9);
  assert.equal(f.length, 9);
  assert.ok(f.every((v) => v >= 0 && v <= 1));
  assert.equal(f[0], 0.11);
  assert.equal(f[1], 0.208);
  assert.equal(f[4], 0.9);
  assert.deepEqual(
    x(0.9, { angle: 360 }).map((v) => +v.toFixed(10)),
    f.map((v) => +v.toFixed(10)),
  );
  assert.throws(() => features(hit(0.9), 0, 1000));
  assert.throws(() => features(hit(NaN), 1000, 1000));
  assert.throws(() => features(hit(0.9, { x: -10 }), 1000, 1000));
  assert.throws(() => features(hit(0.9, { scale: 2 }), 1000, 1000));
});

test("training needs both reviewed classes, valid features and source fingerprints", () => {
  assert.throws(() => train([]));
  assert.throws(() => train([example(0.9, true)]));
  assert.throws(() => train([example(0.9, true), example(0.6, false, "not a hash")]));
  assert.throws(() => train([example(0.9, true), { x: [1], include: false, source }]));
  assert.throws(() => train([example(0.9, true), { x: x(0.6), include: "false", source }]));
  assert.equal(valid(null), false);
  assert.equal(valid({ version: 1 }), false);
});

test("ranking is relative to centroids and does not train on held-out labels", () => {
  const examples = [example(0.98, true), example(0.94, true), example(0.58, false), example(0.62, false)];
  const before = structuredClone(examples),
    model = train(examples);
  assert.deepEqual(examples, before);
  assert.ok(valid(model));
  assert.deepEqual(model.sources, [source]);
  const held = x(0.96);
  assert.ok(rank(model, held) > rank(model, x(0.6)));
  assert.ok(rank(model, held) >= 0 && rank(model, held) <= 1);
  assert.deepEqual(model.sources, [source]);
  assert.ok(!model.sources.includes(heldOut));
  assert.throws(() => rank(model, [NaN]));
  assert.throws(() => rank({ ...model, version: 2 }, held));
});

test("corrections retrain centroids from current decisions", () => {
  const initial = [example(0.98, true), example(0.94, true), example(0.58, false), example(0.62, false)];
  const corrected = structuredClone(initial);
  corrected[1].include = false;
  const old = train(initial),
    next = train(corrected);
  assert.deepEqual(old.counts, { include: 2, exclude: 2 });
  assert.deepEqual(next.counts, { include: 1, exclude: 3 });
  assert.notDeepEqual(old.centroids, next.centroids);
  assert.ok(rank(next, x(0.94)) < rank(old, x(0.94)));
  assert.ok(valid(JSON.parse(JSON.stringify(next))));
  assert.equal(valid({ ...next, sources: [source, source] }), false);
  assert.equal(valid({ ...next, centroids: { ...next.centroids, include: [Infinity] } }), false);
  assert.equal(valid({ ...next, centroids: { ...next.centroids, include: Array(9) } }), false);
});

test("indistinguishable classes return a neutral rank", () => {
  const model = train([example(0.8, true), example(0.8, false)]);
  assert.equal(rank(model, x(0.8)), 0.5);
  assert.equal(rank(model, x(0.5)), 0.5);
});
