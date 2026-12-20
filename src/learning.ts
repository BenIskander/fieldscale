import type { Match } from "./symbol-types.ts";

export type Features = number[];
export type Model = {
  version: 1;
  featureVersion: 1;
  centroids: { include: Features; exclude: Features };
  counts: { include: number; exclude: number };
  sources: string[];
};

const dimensions = 9;
const fingerprint = /^[a-f0-9]{64}$/;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
// Center coordinates, relative width/height, similarity, angle sin/cos,
// scale and aspect. Location gets less weight than appearance.
const weights = [0.25, 0.25, 1, 1, 2, 1, 1, 1, 0.75];

function validFeatures(x: unknown): x is Features {
  return (
    Array.isArray(x) &&
    x.length === dimensions &&
    Array.from(x).every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1)
  );
}

/** Extract only geometric and matcher evidence. Review labels never enter features. */
export function features(m: Match, width: number, height: number): Features {
  if (
    !m ||
    ![width, height, m.x, m.y, m.width, m.height, m.score, m.angle, m.scale].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0 ||
    m.width <= 0 ||
    m.height <= 0 ||
    m.x < 0 ||
    m.y < 0 ||
    m.x + m.width > width + 1 ||
    m.y + m.height > height + 1 ||
    m.score < 0 ||
    m.score > 1 ||
    Math.abs(m.angle) > 360 ||
    m.scale < 0.5 ||
    m.scale > 1.25
  )
    throw Error("Invalid symbol features.");
  const angle = (m.angle * Math.PI) / 180;
  return [
    clamp((m.x + m.width / 2) / width),
    clamp((m.y + m.height / 2) / height),
    clamp(m.width / width),
    clamp(m.height / height),
    m.score,
    clamp((Math.sin(angle) + 1) / 2),
    clamp((Math.cos(angle) + 1) / 2),
    clamp((m.scale - 0.5) / 0.75),
    m.width / (m.width + m.height),
  ];
}

/** Fit class means from reviewed examples only. Source is the PDF SHA-256. */
export function train(examples: { x: Features; include: boolean; source: string }[]): Model {
  if (!Array.isArray(examples) || !examples.length || examples.length > 100_000)
    throw Error("Supply reviewed examples.");
  const sums = { include: Array<number>(dimensions).fill(0), exclude: Array<number>(dimensions).fill(0) };
  const counts = { include: 0, exclude: 0 },
    sources = new Set<string>();
  for (const example of examples) {
    if (
      !example ||
      !validFeatures(example.x) ||
      typeof example.include !== "boolean" ||
      typeof example.source !== "string" ||
      !fingerprint.test(example.source)
    )
      throw Error("Each reviewed example needs valid features, a decision and a PDF fingerprint.");
    const key = example.include ? "include" : "exclude";
    counts[key]++;
    sources.add(example.source);
    for (let i = 0; i < dimensions; i++) sums[key][i] += example.x[i];
  }
  if (!counts.include || !counts.exclude) throw Error("Training needs included and excluded examples.");
  return {
    version: 1,
    featureVersion: 1,
    centroids: {
      include: sums.include.map((n) => n / counts.include),
      exclude: sums.exclude.map((n) => n / counts.exclude),
    },
    counts,
    sources: [...sources].sort(),
  };
}

/** Check persisted models before use. This does not establish held-out performance. */
export function valid(model: unknown): model is Model {
  if (!model || typeof model !== "object") return false;
  const m = model as Partial<Model>;
  return (
    m.version === 1 &&
    m.featureVersion === 1 &&
    !!m.centroids &&
    validFeatures(m.centroids.include) &&
    validFeatures(m.centroids.exclude) &&
    !!m.counts &&
    Number.isSafeInteger(m.counts.include) &&
    m.counts.include > 0 &&
    Number.isSafeInteger(m.counts.exclude) &&
    m.counts.exclude > 0 &&
    m.counts.include + m.counts.exclude <= 100_000 &&
    Array.isArray(m.sources) &&
    m.sources.length > 0 &&
    m.sources.length <= m.counts.include + m.counts.exclude &&
    Array.from(m.sources).every((s) => typeof s === "string" && fingerprint.test(s)) &&
    new Set(m.sources).size === m.sources.length
  );
}

/** Relative proximity score. It is a ranking value, not a probability. */
export function rank(model: Model, x: Features): number {
  if (!valid(model) || !validFeatures(x)) throw Error("Invalid symbol model or features.");
  const distance = (centroid: Features) =>
    Math.sqrt(centroid.reduce((sum, n, i) => sum + weights[i] * (n - x[i]) ** 2, 0));
  const positive = distance(model.centroids.include),
    negative = distance(model.centroids.exclude);
  return positive + negative === 0 ? 0.5 : negative / (positive + negative);
}
