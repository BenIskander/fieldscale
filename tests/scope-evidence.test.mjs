import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyBook, makeLine, evaluate } from "../src/estimate.ts";
import { analyze, checkCitations, cite } from "../src/scope-evidence.ts";

function note(text, options = {}) {
  return { text, source: "PDF", page: 1, box: { x: 12, y: 15, width: 70, height: 12 }, ...options };
}

function fixture() {
  const sheet = (page, label, items) => ({
    page,
    label,
    items,
    width: 1440,
    height: 1000,
    transform: "upright",
    zones: [],
  });
  const count = (id, name) => ({
    id,
    name,
    kind: "count",
    unit: "ft",
    points: [{ x: 120, y: 150 }],
    holes: [],
    doors: 0,
    depth: 0,
        material: "",
  });
  return {
    id: "scope-test",
    label: "Synthetic scope",
    version: 1,
    hash: "a".repeat(64),
    revision: "Original",
    events: [],
    sheets: {
      1: sheet(1, "E-101", [count("t1", "Fixtures")]),
      2: sheet(2, "E-102", [count("t2", "Outlets")]),
    },
  };
}

test("flags negation, exceptions and superseded notes without interpreting quantities or units", () => {
  const inputs = [
    note("LT-100 — DO NOT INCLUDE 24 EA"),
    note("LT-200 — 24 LF EXCEPT IN COURTYARD"),
    note("LT-300 — SUPERSEDED: PROVIDE 12 EA"),
    note("LT-400 — PROVIDE 2.5 m; check dimensions", { source: "OCR", confidence: 71 }),
  ];
  const result = analyze(inputs);
  assert.deepEqual(
    result.map((row) => row.note.text),
    inputs.map((row) => row.text),
  );
  assert.deepEqual(
    result.map((row) => row.blocked),
    [true, true, true, false],
  );
  assert.ok(result[0].flags.includes("Negation or exception"));
  assert.ok(result[1].flags.includes("Negation or exception"));
  assert.ok(result[2].flags.includes("Superseded"));
  assert.ok(result[3].flags.includes("Uncertain"));
  assert.ok(result[3].flags.some((flag) => flag.startsWith("OCR")));
  assert.equal(Object.hasOwn(result[3], "quantity"), false);
  assert.equal(Object.hasOwn(result[3], "unit"), false);
});

test("flags contradicting unit/scope notes, while identical repeated text does not create conflict", () => {
  const [scheduled, otherUnits, first, repeat] = analyze([
    note("LT-100 SCHEDULE — PROVIDE 12 EA"),
    note("LT-100 — PROVIDE 12 LF"),
    note("LT-200 — CONFIRM SITE CONDITIONS"),
    note("LT-200 — CONFIRM SITE CONDITIONS"),
  ]);
  assert.ok(scheduled.flags.includes("Schedule"));
  assert.equal(scheduled.conflict, true);
  assert.equal(otherUnits.conflict, true);
  assert.equal(first.conflict, false);
  assert.equal(repeat.conflict, false);
});

test("flags a conflict on the second tag and common exclusion and supersession variants", () => {
  const [shared, exception, cancellation] = analyze([
    note("LT-100 / LT-200 PROVIDE 12 EA"),
    note("LT-200 EXCLUDING ALL CORRIDOR WORK"),
    note("LT-300 CANCELED"),
  ]);
  assert.equal(shared.conflict, true);
  assert.equal(exception.conflict, true);
  assert.equal(exception.blocked, true);
  assert.equal(cancellation.blocked, true);
});

test("saved citations preserve the PDF or OCR quote and location without assigning quantities", () => {
  const project = fixture();
  const extracted = note("LT-100 — VERIFY 12 EA", { source: "OCR", confidence: 70 });
  const citation = cite(project, extracted);
  project.scope = [
    { citation, status: "traced", trace: "t1", reason: "Verified against detail E-101" },
    { citation: cite(project, note("By others", { page: 2 })), status: "dismissed" },
  ];
  const reopened = JSON.parse(JSON.stringify(project));
  checkCitations(reopened);
  assert.deepEqual(reopened.scope, project.scope);
  assert.deepEqual(reopened.scope[0].citation.box, extracted.box);
  assert.equal(reopened.scope[0].citation.text, extracted.text);
  assert.equal(reopened.scope[0].citation.source, "OCR");
  assert.equal(reopened.scope[0].citation.confidence, 70);
  assert.equal(reopened.scope[0].citation.hash, project.hash);
  assert.equal(reopened.scope[0].citation.sheet, "E-101");
  assert.equal(reopened.scope[0].citation.revision, "Original");
  reopened.scope[0].citation.box.x++;
  assert.throws(() => checkCitations(reopened), /citation/i);
});

test("rejects a wrong sheet label, a cross-sheet trace link, and a dismissed citation with a trace", () => {
  for (const change of [
    (decision) => {
      decision.citation.sheet = "E-102";
    },
    (decision) => {
      decision.trace = "t2";
    },
    (decision) => {
      decision.status = "dismissed";
    },
  ]) {
    const project = fixture();
    const decision = { citation: cite(project, note("LT-100")), status: "traced", trace: "t1" };
    project.scope = [decision];
    change(decision);
    assert.throws(() => checkCitations(project), /scope|citation|sheet|trace/i);
  }
});

test("retirement preserves the historical note and prevents it appearing as live quantity evidence", () => {
  const project = fixture();
  const old = cite(project, note("Confirm the former layout"));
  const active = cite(project, note("LT-100 — Verify 12 EA"));
  project.scope = [
    { citation: old, status: "retired", reason: "Previous trace was removed" },
    { citation: active, status: "traced", trace: "t1", reason: "Checked the cited drawing" },
  ];
  const line = makeLine(project.sheets[1].items[0], "count");
  project.book = { ...emptyBook(), lines: [line] };
  checkCitations(project);
  const entry = evaluate(project, line);
  assert.ok(entry.stamp.includes(active.text));
  assert.ok(entry.stamp.includes("Checked the cited drawing"));
  assert.equal(entry.stamp.includes(old.text), false);
  assert.equal(project.scope[0].citation.text, old.text);
});

test("whitespace variations keep exclusions blocked", () => {
  for (const text of ["PROVIDE BY\u00a0OTHERS", "EXISTING TO\tREMAIN"])
    assert.equal(analyze([note(text)])[0].blocked, true);
});
