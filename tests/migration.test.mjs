import assert from "node:assert/strict";
import test from "node:test";
import { seed } from "../src/project.ts";
import { restoreQuantities, guardData } from "../src/quantity-safety.ts";
import { approve, ledger, sampleBook, handoff } from "../src/estimate.ts";
function example() {
  const sheet = {
    page: 1,
    width: 1440,
    height: 1000,
    transform: "fixture",
    label: "A-101",
    zones: [],
    items: [],
  };
  const p = {
    version: 1,
    label: "Demo",
    id: "demo",
    revision: "original",
    events: [],
    sheets: { 1: sheet },
    hash: "f".repeat(64),
  };
  seed(p, sheet);
  p.book = sampleBook(...sheet.items);
  for (const line of p.book.lines) approve(p, line.id);
  return p;
}
test("legacy import creates a review copy, strips superseded fields and preserves trace IDs", () => {
  const original = example();
  original.book.version = 1;
  original.sheets[1].items[0].formula = "legacy";
  for (const line of original.book.lines) {
    line.priceUnit = line.outputUnit;
    line.rate = "legacy";
    delete line.outputUnit;
  }
  const next = restoreQuantities(structuredClone(original));
  assert.equal(original.book.version, 1);
  assert.equal(next.book.version, 2);
  assert.equal(next.book.lines[0].trace, original.book.lines[0].trace);
  assert.equal(ledger(next).approved, 0);
  assert.ok(!JSON.stringify(next).includes('"rate"'));
  assert.ok(!JSON.stringify(next).includes('"formula"'));
  for (const l of next.book.lines) approve(next, l.id);
  assert.throws(() => handoff(next, "trade"), /outstanding/);
});
test("unsupported financial extensions and stale scope cannot be saved as verified", () => {
  const p = example();
  assert.throws(() => guardData({ extension: { currency: "unsupported" } }));
  p.book.notes = "Verify slab revision";
  assert.equal(ledger(p).approved, 0);
  assert.throws(() => handoff(p, "trade"));
});
test("duplicate trace components cannot evade review by changing output basis", () => {
  const p = example();
  p.book.lines.push({ ...p.book.lines[2], basis: "outer", id: "extra" });
  assert.throws(() => ledger(p), /already linked/);
});
