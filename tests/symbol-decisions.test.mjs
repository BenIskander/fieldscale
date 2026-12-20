import assert from "node:assert/strict";
import { test } from "node:test";
import { trace } from "../src/project.ts";
import { checkSearch, commitSearch, suggest } from "../src/symbol-decisions.ts";

const date = "2026-01-01T10:00:00.000Z";
const name = "Light fixtures";
const hit = (x, y) => ({ x: x - 4, y: y - 4, width: 8, height: 8, score: 0.9, angle: 0, scale: 1 });
const candidate = (x, y, state, extra = {}) => ({ ...hit(x, y), state, ...extra });

function projectFixture() {
  const sheets = Object.fromEntries(
    [1, 2].map((page) => [
      page,
      { page, label: `A-10${page}`, width: 100, height: 100, transform: "upright", zones: [], items: [] },
    ]),
  );
  return {
    id: "symbol-review",
    label: "Synthetic plan",
    version: 1,
    hash: "a".repeat(64),
    revision: "Original",
    sheets,
    events: [],
  };
}

function runFixture(project, sheets) {
  return {
    name,
    date,
    hash: project.hash,
    revision: project.revision,
    threshold: 0.82,
    page: 1,
    region: { x: 16, y: 16, width: 8, height: 8 },
    sheets,
  };
}

const states = (candidates) => candidates.map((match) => match.state);

test("commits only included candidates and preserves exclusions and manual lineage on rescan", () => {
  const project = projectFixture();
  const hits = [hit(20, 20), hit(80, 20), hit(30, 40), hit(60, 60)];
  const manual = trace("count", "Manually reviewed fixtures", [{ x: 30, y: 40 }]);
  project.sheets[1].items.push(manual);
  const [installed, legend, existing] = suggest(project, 1, name, hits.slice(0, 3));
  assert.equal(existing.state, "existing");
  assert.deepEqual(states(suggest(project, 1, name, [hit(32, 40)])), ["existing"]);
  legend.state = "excluded";
  const manualMiss = candidate(60, 60, "included", { score: 0, manual: true });
  const review = runFixture(project, [{ page: 1, items: [installed, legend, existing, manualMiss] }]);

  commitSearch(project, review);
  const [unchanged, added] = project.sheets[1].items;
  assert.equal(unchanged.id, manual.id);
  assert.deepEqual(unchanged.points, [{ x: 30, y: 40 }]);
  assert.equal(added.name, name);
  assert.deepEqual(added.points, [
    { x: 20, y: 20 },
    { x: 60, y: 60 },
  ]);
  assert.deepEqual(project.searches, [review]);

  // Save/reopen JSON must preserve decisions independent of the live candidates.
  manualMiss.state = "excluded";
  assert.equal(project.searches[0].sheets[0].items[3].state, "included");
  const restored = JSON.parse(JSON.stringify(project));
  checkSearch(restored);
  assert.deepEqual(states(suggest(restored, 1, "  LIGHT FIXTURES  ", hits)), [
    "existing",
    "excluded",
    "existing",
    "existing",
  ]);
  assert.deepEqual(states(suggest(restored, 2, name, hits)), [
    "included",
    "included",
    "included",
    "included",
  ]);

  const countBefore = restored.sheets[1].items.flatMap((item) => item.points);
  commitSearch(restored, runFixture(restored, [{ page: 1, items: suggest(restored, 1, name, hits) }]));
  assert.deepEqual(
    restored.sheets[1].items.flatMap((item) => item.points),
    countBefore,
  );
  assert.equal(restored.searches.length, 2);
});

test("a moved count stays manual and does not automatically re-add the reviewed old location", () => {
  const project = projectFixture();
  const prior = trace("count", name, [{ x: 50, y: 60 }]);
  project.sheets[1].items.push(prior);
  commitSearch(project, runFixture(project, [{ page: 1, items: [candidate(20, 20, "included")] }]));
  assert.equal(project.sheets[1].items.length, 1);
  assert.deepEqual(prior.points, [
    { x: 50, y: 60 },
    { x: 20, y: 20 },
  ]);
  prior.points[1] = { x: 24, y: 24 };

  const after = suggest(project, 1, name, [hit(20, 20), hit(24, 24), hit(40, 40)]);
  assert.deepEqual(states(after), ["excluded", "existing", "included"]);
  assert.deepEqual(prior.points, [
    { x: 50, y: 60 },
    { x: 24, y: 24 },
  ]);
  assert.equal(project.searches[0].sheets[0].items[0].x, 16);
});

test("rejects stale source revisions and already marked manual points at commit time", () => {
  const project = projectFixture();
  const review = runFixture(project, [{ page: 1, items: [candidate(20, 20, "included")] }]);
  project.sheets[1].items.push(trace("count", "Existing manual group", [{ x: 22, y: 20 }]));
  assert.throws(() => commitSearch(project, review), /already marked|overlap/i);
  assert.equal(project.sheets[1].items.length, 1);
  assert.equal(project.searches, undefined);
  project.revision = "Second revision";
  assert.throws(() => commitSearch(project, review), /source changed/i);
});

test("rejects overlapping new detections and manual misses in the same reviewed batch", () => {
  const project = projectFixture();
  const original = trace("count", name, [{ x: 80, y: 80 }]);
  original.reason = "Reviewed near points elsewhere on the sheet";
  project.sheets[1].items.push(original);
  const detections = [
    candidate(20, 20, "included"),
    candidate(21, 20, "included", { manual: true, score: 0 }),
  ];
  const review = runFixture(project, [{ page: 1, items: detections }]);
  assert.throws(() => commitSearch(project, review), /already marked|duplicate|distinct|overlap/i);
});

test("validates saved template geometry, unique review sheets and the manual marker flag", () => {
  const valid = projectFixture();
  valid.searches = [runFixture(valid, [{ page: 1, items: [candidate(20, 20, "included")] }])];
  checkSearch(valid);
  for (const corrupt of [
    (run) => {
      run.region.x = -1;
    },
    (run) => {
      run.page = 999;
    },
    (run) => {
      run.region.width = 999;
    },
    (run) => {
      run.sheets.push(structuredClone(run.sheets[0]));
    },
    (run) => {
      run.sheets[0].items[0].manual = "false";
    },
  ]) {
    const damaged = structuredClone(valid);
    corrupt(damaged.searches[0]);
    assert.throws(() => checkSearch(damaged), /symbol|search|review|template|duplicate/i);
  }
});
