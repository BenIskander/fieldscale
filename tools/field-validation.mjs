import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

function requireValid(value) {
  if (!value) throw Error("Invalid field evidence. Check IDs, boxes and matched trial records.");
}
function id(value) {
  requireValid(typeof value === "string" && value.length && value.trim() === value);
  return value;
}
function unique(rows) {
  requireValid(
    Array.isArray(rows) && rows.length > 0 && new Set(rows.map((row) => id(row.id))).size === rows.length,
  );
  return rows;
}
function boxes(rows) {
  requireValid(Array.isArray(rows));
  for (const b of rows) {
    requireValid(
      Array.isArray(b) &&
        b.length === 4 &&
        b.every(Number.isFinite) &&
        b[2] > 0 &&
        b[3] > 0 &&
        Number.isFinite(b[2] * b[3]) &&
        b[2] * b[3] > 0 &&
        Number.isFinite(b[0] + b[2]) &&
        Number.isFinite(b[1] + b[3]),
    );
  }
  return rows;
}
function intersects([x, y, w, h], [u, v, a, b]) {
  const area =
    Math.max(0, Math.min(x + w, u + a) - Math.max(x, u)) *
    Math.max(0, Math.min(y + h, v + b) - Math.max(y, v));
  return area / (w * h + a * b - area) >= 0.5;
}
// An augmenting path reassigns an ambiguous hit when a later hit has just one possible target.
function matches(predictions, targets) {
  const choices = predictions.map((p) => targets.flatMap((t, i) => (intersects(p, t) ? [i] : [])));
  const paired = new Map();
  function visit(i, seen) {
    for (const target of choices[i]) {
      if (seen.has(target)) continue;
      seen.add(target);
      if (!paired.has(target) || visit(paired.get(target), seen)) {
        paired.set(target, i);
        return true;
      }
    }
    return false;
  }
  for (const i of choices.keys()) visit(i, new Set());
  return paired.size;
}

const ratio = (n, d) => (d ? n / d : null);
function aggregate(rows, method) {
  let tp = 0,
    fp = 0,
    fn = 0,
    excluded = 0,
    leaked = 0;
  for (const row of rows) {
    const s = row[method];
    tp += s.tp;
    fp += s.fp;
    fn += s.fn;
    excluded += s.excluded;
    leaked += s.leaked;
  }
  return {
    tp,
    fp,
    fn,
    leaked,
    excluded,
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    f1: ratio(2 * tp, 2 * tp + fp + fn),
    leakage: ratio(leaked, excluded),
  };
}
function summarize(rows) {
  return { baseline: aggregate(rows, "baseline"), learned: aggregate(rows, "learned") };
}
function grouped(rows, key) {
  return Array.from(
    Map.groupBy(rows, (row) => row[key]),
    ([id, entries]) => ({ id, ...summarize(entries) }),
  );
}
const median = (values) => {
  if (!values.length) return null;
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
};
const modes = ["manual", "baseline", "learned"];
function trialReport(trials, rows) {
  requireValid(Array.isArray(trials));
  const seen = new Set();
  const details = [];
  for (const t of trials) {
    const row = rows.find((r) => r.project === t.project && r.sheet === t.sheet && r.class === t.class);
    const key = JSON.stringify([id(t.reviewer), t.project, t.sheet, t.class]);
    requireValid(
      row &&
        !seen.has(key) &&
        Array.isArray(t.order) &&
        t.order.length === 3 &&
        modes.every((m) => t.order.includes(m)),
    );
    seen.add(key);
    const expected = row.baseline.tp + row.baseline.fn;
    for (const method of modes) {
      const r = t[method];
      requireValid(
        r && Number.isFinite(r.seconds) && r.seconds > 0 && Number.isSafeInteger(r.count) && r.count >= 0,
      );
      const error = Math.abs(r.count - expected);
      details.push({
        reviewer: t.reviewer,
        project: t.project,
        sheet: t.sheet,
        class: t.class,
        method,
        position: t.order.indexOf(method) + 1,
        expected,
        seconds: r.seconds,
        corrected: r.count,
        absoluteError: error,
        relativeError: ratio(error, expected),
      });
    }
  }
  const results = modes.map((method) => {
    const items = details.filter((r) => r.method === method);
    return {
      method,
      medianSeconds: median(items.map((r) => r.seconds)),
      meanAbsoluteError: ratio(
        items.reduce((v, r) => v + r.absoluteError, 0),
        items.length,
      ),
      positions: [1, 2, 3].map((n) => items.filter((r) => r.position === n).length),
    };
  });
  const manual = results[0].medianSeconds;
  return {
    tasks: trials.length,
    reviewers: new Set(trials.map((t) => t.reviewer)).size,
    results: results.map((r) => ({ ...r, timeSavedFraction: manual ? 1 - r.medianSeconds / manual : null })),
    details,
  };
}

export function evaluate(data) {
  const rows = [];
  const projects = unique(data.projects);
  requireValid(new Set(projects.map((p) => id(p.family))).size === projects.length);
  for (const project of projects)
    for (const sheet of unique(project.sheets))
      for (const c of unique(sheet.classes)) {
        const installed = boxes(c.installed),
          excluded = boxes(c.excluded);
        const truth = [...installed, ...excluded];
        requireValid(new Set(truth.map(box => JSON.stringify(box))).size === truth.length);
        function score(predictions) {
          const tp = matches(boxes(predictions), installed);
          return {
            tp,
            fp: predictions.length - tp,
            fn: installed.length - tp,
            excluded: excluded.length,
            leaked: matches(predictions, excluded),
          };
        }
        rows.push({
          project: project.id,
          sheet: sheet.id,
          class: c.id,
          baseline: score(c.baseline),
          learned: score(c.learned),
        });
      }
  const total = summarize(rows);
  const counts = total.baseline;
  const trials = trialReport(data.trials, rows);
  const zero = rows.filter((r) => !r.baseline.tp && !r.baseline.fn);
  const coverage = {
    projects: projects.length,
    installed: counts.tp + counts.fn,
    excluded: counts.excluded,
    zeroReferenceGroups: zero.length,
  };
  // Eligibility for manual evidence review only. No program can attest to annotation independence.
  const eligible =
    projects.length >= 5 &&
    coverage.installed >= 200 &&
    coverage.excluded > 0 &&
    zero.length > 0 &&
    trials.results.every((r) => r.positions.every((n) => n > 0 && n === r.positions[0])) &&
    projects.every((p) => trials.details.some((t) => t.project === p.id));
  return {
    ...total,
    projects: grouped(rows, "project"),
    classes: grouped(rows, "class"),
    rows,
    zeroReference: summarize(zero),
    coverage,
    trials,
    eligible,
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = evaluate(JSON.parse(readFileSync(0, "utf8").replace(/^\uFEFF/, "")));
    console.log(JSON.stringify(result, null, 2));
  } catch {
    console.error("Invalid evidence. No report generated. See TESTING.md.");
    process.exitCode = 1;
  }
}
