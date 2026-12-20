import assert from "node:assert/strict";
import { test } from "node:test";
import { pack, unpack } from "../src/archive.ts";
import { approve, handoff, ledger, reconcile, sampleBook, snapshot } from "../src/estimate.ts";
import { seed } from "../src/project.ts";

const pdf = new TextEncoder().encode("%PDF-1.4\nSynthetic source\n%%EOF");
const hash = Buffer.from(await crypto.subtle.digest("SHA-256", pdf)).toString("hex");
function sample() {
  const sheet = { page: 1, width: 1440, height: 1000, label: "A-101", transform: "upright", zones: [], items: [] };
  const project = { version: 1, id: "p", label: "Fiction", hash, revision: "Original", sheets: { 1: sheet }, events: [] };
  seed(project, sheet);
  project.book = sampleBook(...sheet.items);
  return project;
}
function approveEach(project) {
  for (const line of project.book.lines) approve(project, line.id);
}
function widen(project) {
  const [a, b, c, d] = project.sheets[1].items[0].holes[0];
  const middle = (a.x + b.x) / 2;
  a.x = d.x = middle - 120;
  b.x = c.x = middle + 120;
}
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8 * Math.max(1, Math.abs(b)), `${a} != ${b}`);
function quantities(project, expected) {
  const entries = ledger(project).entries;
  assert.equal(entries.length, expected.length);
  for (const [i, entry] of entries.entries()) close(entry.quantity, expected[i]);
}

test("reference quantities and independent approvals gate handoff", () => {
  const project = sample();
  quantities(project, [22.4, 1267.2, 134, 12]);
  assert.equal(ledger(project).approved, 0);
  assert.throws(() => handoff(project, "trade"));
  approve(project, project.book.lines[0].id);
  assert.equal(ledger(project).approved, 1);
  assert.equal(ledger(project).unresolved.length, 3);
  approveEach(project);
  assert.equal(ledger(project).ready, true);
  const items = handoff(project, "trade").items;
  assert.equal(items.length, 4);
  for (const [i, expected] of [22.4, 1267.2, 134, 12].entries())
    close(items.find((item) => item.description === project.book.lines[i].name).quantity, expected);
  assert.equal(handoff(project, "boq").items.length, 4);
});

test("opening edits invalidate only dependent lines through undo and redo", () => {
  const before = sample();
  approveEach(before);
  const after = structuredClone(before);
  widen(after);
  assert.equal(reconcile(before, after).length, 2);
  quantities(after, [570 * 1.05 / 27, 1254, 134, 12]);
  assert.deepEqual(ledger(after).entries.map((e) => e.state), ["Review", "Review", "Approved", "Approved"]);
  assert.equal(ledger(after).approved, 2);
  assert.throws(() => handoff(after, "trade"));
  const undone = structuredClone(before);
  reconcile(after, undone, true);
  quantities(undone, [22.4, 1267.2, 134, 12]);
  assert.equal(ledger(undone).approved, 2);
  const redone = structuredClone(after);
  reconcile(undone, redone, true);
  assert.equal(ledger(redone).approved, 2);
  for (const { line } of ledger(redone).unresolved) approve(redone, line.id);
  assert.equal(ledger(redone).ready, true);
  quantities(redone, [570 * 1.05 / 27, 1254, 134, 12]);
});

test("duplicates and incomplete overrides cannot be approved", () => {
  const project = sample();
  const trim = project.book.lines[2];
  project.book.lines.push({ ...trim, id: "duplicate", name: "  BASE TRIM  " });
  assert.throws(() => ledger(project), /already/i);
  project.book.lines.pop();
  trim.override = { amount: 132, prior: 134, unit: "LF", reason: "", author: "Estimator", time: "2025-02-14T12:00:00Z" };
  assert.throws(() => ledger(project), /override audit record/i);
  trim.override.reason = "Two feet supplied separately";
  const entry = ledger(project).entries[2];
  close(entry.measured, 134);
  close(entry.amount, 132);
  approve(project, trim.id);
  assert.equal(ledger(project).approved, 1);
  trim.override.amount = 131;
  assert.equal(ledger(project).approved, 0);
});

test("archive retains quantity settings, approvals and revision snapshots", async () => {
  const project = sample();
  approveEach(project);
  project.book.revisions.push({ date: "2025-02-14", label: "Snapshot", lines: snapshot(project) });
  const restored = await unpack(await pack(project, pdf));
  assert.deepEqual(restored.pdf, pdf);
  assert.deepEqual(restored.project.book, project.book);
  quantities(restored.project, [22.4, 1267.2, 134, 12]);
  assert.equal(ledger(restored.project).approved, 4);
  assert.deepEqual(handoff(restored.project, "trade"), handoff(project, "trade"));
});
