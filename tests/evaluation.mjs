import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { cpus } from "node:os";
import { chromium } from "playwright";

// Evaluation settings and training labels fixed before scoring Cedar Annex.
const protocol = Object.freeze({
  correlation: 0.85,
  learnedCutoff: 0.5,
  overlap: 0.5,
  ppi: 100,
  angles: [0, 90, 180, 270],
  scales: [1],
  trainingFamily: "Willow Creek",
  heldOutFamily: "Cedar Annex",

});
const trainingTemplate = { x: 282, y: 242, width: 36, height: 36 };
const trainingTruth = [260, 380, 740].flatMap((y) =>
  [300, 540, 780, 1020].map((x) => ({
    x: x - 18,
    y: y - 18,
    width: 36,
    height: 36,
  })),
);
const root = new URL("../", import.meta.url);
const [willowPdf, cedarPdf, cedarLabels] = await Promise.all([
  readFile(new URL("public/sample.pdf", root)),
  readFile(new URL(".verify/symbols.pdf", root)),
  readFile(new URL(".verify/symbols.json", root), "utf8"),
]);
const digest = (data) => createHash("sha256").update(data).digest("hex");
const willowSource = digest(willowPdf);
const cedarSource = digest(cedarPdf);
assert.notEqual(willowSource, cedarSource);
const truth = JSON.parse(cedarLabels);
assert.deepEqual(
  truth.expected.map((s) => [s.page, s.installed]),
  [
    [1, 6],
    [2, 3],
    [3, 0],
  ],
);
const protocolFingerprint = digest(
  JSON.stringify([protocol, trainingTemplate, trainingTruth, willowSource, cedarSource, digest(cedarLabels)]),
);

function iou(a, b) {
  const width = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const height = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const common = width * height;
  return common / (a.width * a.height + b.width * b.height - common);
}

function assignment(predictions, targets) {
  const edges = predictions.map((hit) =>
    targets
      .map((target, index) => ({ index, overlap: iou(hit, target) }))
      .filter(({ overlap }) => overlap >= protocol.overlap)
      .sort((a, b) => b.overlap - a.overlap),
  );
  const matched = new Map();
  function add(prediction, visited) {
    for (const { index } of edges[prediction]) {
      if (visited.has(index)) continue;
      visited.add(index);
      if (!matched.has(index) || add(matched.get(index), visited)) {
        matched.set(index, prediction);
        return true;
      }
    }
    return false;
  }
  predictions.forEach((_, index) => {
    add(index, new Set());
  });
  return new Set(matched.values());
}

const rate = (numerator, denominator) => (denominator ? numerator / denominator : null);

function summarize(tp, fp, fn, legend, schedule, legendExamples, scheduleExamples) {
  return {
    tp,
    fp,
    fn,
    precision: rate(tp, tp + fp),
    recall: rate(tp, tp + fn),
    f1: rate(2 * tp, 2 * tp + fp + fn),
    legendHits: legend,
    scheduleHits: schedule,
    legendLeakagePerExample: rate(legend, legendExamples),
    scheduleLeakagePerExample: rate(schedule, scheduleExamples),
    leakagePerPrediction: rate(legend + schedule, tp + fp),
    countErrorEa: fp - fn,
  };
}

function evaluate(pages, choose, seedSensitivity = false) {
  const rows = pages.map(({ page, hits }) => {
    const annotations = truth.annotations.filter((annotation) => annotation.page === page);
    const installed = annotations.filter((annotation) => annotation.role === "installed");
    let predictions = hits.filter(choose);
    if (seedSensitivity && page === 1) {
      // Remove the template instance and its matching predictions from both methods.
      installed.shift();
      predictions = predictions.filter((hit) => iou(hit, truth.reference) < protocol.overlap);
    }
    const installedMatches = assignment(
      predictions,
      installed.map(({ box }) => box),
    );
    const falsePositives = predictions.filter((_, index) => !installedMatches.has(index));
    const byRole = (role) =>
      annotations.filter((annotation) => annotation.role === role).map(({ box }) => box);
    const legend = byRole("legend");
    const schedule = byRole("schedule");
    return {
      page,
      legendExamples: legend.length,
      scheduleExamples: schedule.length,
      ...summarize(
        installedMatches.size,
        falsePositives.length,
        installed.length - installedMatches.size,
        assignment(falsePositives, legend).size,
        assignment(falsePositives, schedule).size,
        legend.length,
        schedule.length,
      ),
      otherFalsePositives: falsePositives.length - assignment(falsePositives, [...legend, ...schedule]).size,
    };
  });
  const sum = (key) => rows.reduce((n, row) => n + row[key], 0);
  return {
    aggregate: summarize(
      sum("tp"),
      sum("fp"),
      sum("fn"),
      sum("legendHits"),
      sum("scheduleHits"),
      sum("legendExamples"),
      sum("scheduleExamples"),
    ),
    byPage: rows,
  };
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  await page.route("**/learning-evaluation", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Held-out evaluation</title>",
    }),
  );
  const base = process.env.FIELDSCALE_TEST_URL ?? "http://127.0.0.1:48236";
  await page.goto(new URL("/learning-evaluation", base).href);
  const settings = {
    threshold: protocol.correlation,
    ppi: protocol.ppi,
    angles: protocol.angles,
    scales: protocol.scales,
  };
  const trainingScan = await page.evaluate(
    async ({ bytes, region, settings }) => {
      const { scan } = await import("/src/scan.ts");
      const started = performance.now();
      const [sheet] = await scan(
        Uint8Array.from(bytes),
        { ...settings, page: 1, first: 1, last: 1, region },
        new AbortController().signal,
        () => {},
      );
      return { hits: sheet.hits, ms: performance.now() - started };
    },
    { bytes: [...willowPdf], region: trainingTemplate, settings },
  );
  const labels = assignment(trainingScan.hits, trainingTruth);
  assert.equal(labels.size, 12);
  const examples = trainingScan.hits.map((hit, index) => ({
    hit,
    include: labels.has(index),
    source: willowSource,
  }));
  assert.ok(examples.filter(({ include }) => !include).length >= 2);
  assert.deepEqual([...new Set(examples.map(({ source }) => source))], [willowSource]);

  // The learner and correction exercise receive only Willow Creek observations.
  const trained = await page.evaluate(async (rows) => {
    const { features, train, rank } = await import("/src/learning.ts");
    const examples = rows.map(({ hit, include, source }) => ({
      x: features(hit, 1440, 1000),
      include,
      source,
    }));
    const start = performance.now();
    const model = train(examples);
    const trainMs = performance.now() - start;
    const correctionIndex = examples.findIndex(({ include }) => !include);
    const wrong = examples.map((example, i) =>
      i === correctionIndex ? { ...example, include: true } : example,
    );
    const before = rank(train(wrong), examples[correctionIndex].x);
    const after = rank(model, examples[correctionIndex].x);
    return { model, trainMs, correction: { before, after, source: examples[correctionIndex].source } };
  }, examples);
  assert.deepEqual(trained.model.sources, [willowSource]);
  assert.equal(trained.correction.source, willowSource);
  assert.ok(
    trained.correction.after < trained.correction.before,
    "Correcting a training negative should lower its score",
  );

  // Annotation roles stay in Node. The selected template and drawing bytes are
  // ordinary scan inputs. Targets from the training and assessment families are distinct.
  const heldOut = await page.evaluate(
    async ({ bytes, region, size, settings, model }) => {
      const { scan } = await import("/src/scan.ts");
      const { features, rank } = await import("/src/learning.ts");
      const start = performance.now();
      const pages = await scan(
        Uint8Array.from(bytes),
        { ...settings, page: 1, first: 1, last: 3, region },
        new AbortController().signal,
        () => {},
      );
      const scanMs = performance.now() - start;
      const ranked = pages.map(({ page, tiles, hits }) => ({
        page,
        tiles,
        hits: hits.map((hit) => ({ ...hit, rank: rank(model, features(hit, size[0], size[1])) })),
      }));
      return { pages: ranked, scanMs, rankMs: performance.now() - start - scanMs };
    },
    { bytes: [...cedarPdf], region: truth.reference, size: truth.pagePoints, settings, model: trained.model },
  );
  assert.deepEqual(
    heldOut.pages.map(({ page }) => page),
    [1, 2, 3],
  );
  assert.ok(
    heldOut.pages
      .flatMap(({ hits }) => hits)
      .every(({ rank }) => Number.isFinite(rank) && rank >= 0 && rank <= 1),
  );
  const passes = (hit) => hit.rank >= protocol.learnedCutoff;
  const baseline = evaluate(heldOut.pages, () => true);
  const learned = evaluate(heldOut.pages, passes);
  for (const result of [baseline, learned]) {
    assert.equal(result.aggregate.tp + result.aggregate.fn, 9);
    assert.equal(result.byPage[2].recall, null);
    if (!result.byPage[2].fp) assert.equal(result.byPage[2].precision, null);
  }
  const f1Gain = learned.aggregate.f1 - baseline.aggregate.f1;
  console.log(
    JSON.stringify(
      {
        protocol,
        protocolFingerprint,
        hardware: { cpu: cpus()[0]?.model, browser: `Edge ${browser.version()}` },
        training: { source: willowSource, positives: labels.size, negatives: examples.length - labels.size },
        heldOut: {
          source: cedarSource,
          truthInstalled: 9,
          truthLegend: 1,
          truthSchedule: 1,
          blankSheets: [3],
        },
        model: {
          version: trained.model.version,
          featureVersion: trained.model.featureVersion,
          fingerprint: digest(JSON.stringify(trained.model)),
        },
        baseline,
        learned,
        f1Gain,
        excludingTemplate: {
          baseline: evaluate(heldOut.pages, () => true, true).aggregate,
          learned: evaluate(heldOut.pages, passes, true).aggregate,
        },
        timingsMs: {
          willowScan: trainingScan.ms,
          training: trained.trainMs,
          cedarScan: heldOut.scanMs,
          cedarRanking: heldOut.rankMs,
        },
        correction: trained.correction,
        limits: {
          manual:
            "Published fixture annotations are the manual reference. Human review timing and counterbalancing were not measured.",
          units: "One class in EA by construction, with no independent unit inference.",
          verification:
            "Synthetic only. No field promotion decision. Ranking filters only the baseline candidate pool and does not find misses.",
        },
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
