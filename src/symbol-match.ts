import type { Ink, Match, MatchSettings } from "./symbol-types.js";

const narrow = () =>
  new Error("Too many similar regions. Use a more distinctive symbol or narrow the search.");
function check(image: Ink, max: number) {
  const { width, height, pixels } = image;
  if (
    !Number.isInteger(width) ||
    width < 1 ||
    !Number.isInteger(height) ||
    height < 1 ||
    width * height > max ||
    !(pixels instanceof Uint8Array) ||
    pixels.length !== width * height
  )
    throw Error("Invalid or oversized visual search image.");
}

export function validateNeedle(needle: Ink) {
  check(needle, 128 * 128);
  const { width, height, pixels } = needle;
  if (Math.min(width, height) < 8 || Math.max(width, height) > 128)
    throw Error("Select a symbol between 8 and 128 pixels on each side.");
  let low = 255,
    high = 0;
  for (const v of pixels) {
    low = Math.min(low, v);
    high = Math.max(high, v);
  }
  let dark = 0,
    light = 0;
  for (const v of pixels) {
    if (v > low + (high - low) * 0.3) dark++;
    else light++;
  }
  if (high - low < 24 || dark < 8 || light < 8)
    throw Error("Select a distinct symbol with visible ink and surrounding paper.");
}

// Sample at pixel centers. Snap trigonometry for exact quarter turns.
function template(image: Ink, angle: number, scale: number): Ink {
  const { width: w, height: h, pixels: src } = image;
  const radians = (angle * Math.PI) / 180;
  const c = Math.round(Math.cos(radians) * 1e10) / 1e10,
    s = Math.round(Math.sin(radians) * 1e10) / 1e10;
  const width = Math.round(scale * (Math.abs(c) * w + Math.abs(s) * h));
  const height = Math.round(scale * (Math.abs(c) * h + Math.abs(s) * w));
  const pixels = new Uint8Array(width * height);
  const get = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? src[y * w + x] : 0);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const dx = (i + 0.5 - width / 2) / scale,
        dy = (j + 0.5 - height / 2) / scale;
      const x = c * dx + s * dy + (w - 1) / 2,
        y = -s * dx + c * dy + (h - 1) / 2;
      const u = Math.floor(x),
        v = Math.floor(y),
        fx = x - u,
        fy = y - v;
      pixels[j * width + i] = Math.round(
        (get(u, v) * (1 - fx) + get(u + 1, v) * fx) * (1 - fy) +
          (get(u, v + 1) * (1 - fx) + get(u + 1, v + 1) * fx) * fy,
      );
    }
  return { width, height, pixels };
}

// Separable binomial smoothing tolerates subpixel rasterization shifts.
function filter({ pixels, width, height }: Ink) {
  const tmp = new Uint8Array(pixels.length),
    out = new Uint8Array(pixels.length);
  function line(from: Uint8Array, to: Uint8Array, n: number, stride: number, base: number) {
    for (let k = 0, p = base; k < n; k++, p += stride) {
      const a = k >= 2 ? from[p - 2 * stride] : 0,
        b = k >= 1 ? from[p - stride] : 0;
      const d = k + 1 < n ? from[p + stride] : 0,
        e = k + 2 < n ? from[p + 2 * stride] : 0;
      to[p] = (a + 4 * b + 6 * from[p] + 4 * d + e + 8) >> 4;
    }
  }
  for (let y = 0; y < height; y++) line(pixels, tmp, width, 1, y * width);
  for (let x = 0; x < width; x++) line(tmp, out, height, width, x);
  return out;
}

// Prefix totals may wrap, but subtraction mod 2^32 is exact for every
// queried rectangle (at most 227 x 227 x 255², including rotation).
function integral({ width, height, pixels }: Ink) {
  const stride = width + 1,
    sum = new Uint32Array(stride * (height + 1)),
    squares = new Uint32Array(sum.length);
  for (let y = 0; y < height; y++) {
    let s = 0,
      q = 0;
    for (let x = 0; x < width; x++) {
      const i = (y + 1) * stride + x + 1,
        v = pixels[y * width + x];
      s += v;
      q += v * v;
      sum[i] = sum[i - stride] + s;
      squares[i] = squares[i - stride] + q;
    }
  }
  return { sum, squares };
}

function build(image: Ink, stride: number) {
  const pixels = filter(image),
    offset: number[] = [],
    ink: number[] = [];
  let sum = 0,
    q = 0;
  for (let i = 0; i < pixels.length; i++) {
    const v = pixels[i];
    if (!v) continue;
    sum += v;
    q += v * v;
    offset.push(Math.floor(i / image.width) * stride + (i % image.width));
    ink.push(v);
  }
  // Equal-mass samples approximate the template dot product without
  // favoring its brightest corner. Jitter each stratum by the golden-ratio
  // fraction to avoid repeatedly sampling the same column in ruled grids.
  const probes = new Int32Array(64);
  for (let k = 0, j = 0, s = 0; k < probes.length; k++) {
    const level = ((k + ((k * 0.61803398875 + 0.5) % 1)) * sum) / probes.length;
    while (j + 1 < ink.length && s + ink[j] < level) s += ink[j++];
    probes[k] = offset[j];
  }
  return {
    sum,
    variance: q - (sum * sum) / pixels.length,
    offset: Int32Array.from(offset),
    ink: Uint8Array.from(ink),
    probes,
  };
}

// Thin hatches can be almost flat after smoothing. Preserve pixel-identical
// copies on the native grid even when a coarse cell would reject them. Use the
// least common template intensity on this page as an exact anchor.
function direct(image: Ink, page: Ink, frequencies: Uint32Array, angle: number, found: Match[]) {
  const { pixels, width, height } = image;
  let anchor = 0;
  for (let i = 0; i < pixels.length; i++) {
    if (!frequencies[pixels[i]]) return;
    if (frequencies[pixels[i]] < frequencies[pixels[anchor]]) anchor = i;
  }
  const value = pixels[anchor],
    u = anchor % width,
    v = Math.floor(anchor / width);
  let work = 0;
  origins: for (let p = page.pixels.indexOf(value); p >= 0; p = page.pixels.indexOf(value, p + 1)) {
    const x = (p % page.width) - u,
      y = Math.floor(p / page.width) - v;
    if (x < 0 || y < 0 || x + width > page.width || y + height > page.height) continue;
    for (let j = 0; j < height; j++) {
      const row = (y + j) * page.width + x;
      for (let i = 0; i < width; i++) {
        if (++work > 100_000_000) throw narrow();
        if (page.pixels[row + i] !== pixels[j * width + i]) continue origins;
      }
    }
    found.push({ x, y, width, height, score: 1, angle, scale: 1 });
    if (found.length > 50_000) throw narrow();
  }
}

// Penalize a missing interior stroke. Global correlation alone can hide
// device variations inside a common outline. A one-pixel neighborhood
// tolerates antialiasing and modest subpixel registration error.
function detailScore(image: Ink, page: Ink, x: number, y: number) {
  const { width: w, height: h, pixels: src } = image;
  const { width: stride, pixels: dst } = page;
  let worst = 0;
  for (let v = 2; v < h - 2; v++)
    for (let u = 2; u < w - 2; u++) {
      const a = v * w + u,
        b = (y + v) * stride + x + u;
      if (Math.abs(src[a] - dst[b]) < 110) continue;
      let sum = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          sum += src[a + j * w + i] - dst[b + j * stride + i];
        }
      worst = Math.max(worst, Math.abs(sum));
    }
  // Cap the penalty to retain looser matches at a low threshold.
  return 1 - 0.25 * Math.max(0, (worst / (9 * 255) - 0.5) * 2);
}

function samePlace(a: Match, b: Match) {
  const dx = Math.abs(a.x - b.x + (a.width - b.width) * 0.5),
    dy = Math.abs(a.y - b.y + (a.height - b.height) * 0.5);
  return dx < 0.18 * (a.width + b.width) && dy < 0.18 * (a.height + b.height);
}

export function match(needle: Ink, page: Ink, options: MatchSettings): Match[] {
  validateNeedle(needle);
  check(page, 6_000_000);
  const { threshold, angles, scales } = options;
  if (
    !(Number.isFinite(threshold) && threshold >= 0.5 && threshold <= 1) ||
    !Array.isArray(angles) ||
    angles.length < 1 ||
    angles.length > 8 ||
    angles.some((a) => !Number.isFinite(a) || Math.abs(a) > 360) ||
    !Array.isArray(scales) ||
    scales.length < 1 ||
    scales.length > 11 ||
    scales.some((s) => !Number.isFinite(s) || s < 0.5 || s > 1.25)
  )
    throw Error("Invalid visual search settings.");
  const { width: pw, height: ph } = page;
  if (Math.min(pw, ph) < 4) return [];
  const frequencies = new Uint32Array(256);
  for (const pixel of page.pixels) frequencies[pixel]++;
  const smoothed = { ...page, pixels: filter(page) },
    values = smoothed.pixels;
  const { sum, squares } = integral(smoothed);
  const found: Match[] = [];
  let scanned = 0,
    work = 0;
  for (const scale of new Set(scales))
    for (const angle of new Set(angles)) {
      const image = template(needle, angle, scale);
      const { width: w, height: h } = image;
      if (w > pw || h > ph) continue;
      if (scale === 1 && angle % 90 === 0) direct(image, page, frequencies, angle, found);
      const t = build(image, pw);
      if (t.variance <= 0) continue;
      const { probes, offset, ink } = t;
      const jump = h * (pw + 1),
        area = w * h;
      for (let top = 0; top <= ph - h; top += 3) {
        for (let left = 0; left <= pw - w; left += 3) {
          const bottom = Math.min(top + 2, ph - h),
            right = Math.min(left + 2, pw - w);
          const center = ((top + bottom) >> 1) * pw + ((left + right) >> 1);
          // A relaxed correlation at the center prunes unlikely 3x3
          // blocks. Every other probe contributes to this cheap estimate.
          const b0 = center + ((top + bottom) >> 1),
            b1 = b0 + w;
          const total = (sum[b1 + jump] - sum[b0 + jump] - sum[b1] + sum[b0]) >>> 0;
          if (!total) continue;
          const avg = total / area;
          let raw = 0;
          for (let k = 0; k < probes.length; k += 2) raw += values[center + probes[k]];
          const delta = ((2 * raw) / probes.length - avg) * t.sum;
          if (delta <= 0) continue;
          const sq = (squares[b1 + jump] - squares[b0 + jump] - squares[b1] + squares[b0]) >>> 0;
          if (delta * delta < t.variance * (sq - total * avg) * 0.25 ** 2) continue;
          scanned += (bottom - top + 1) * (right - left + 1);
          if (scanned > 30_000_000) throw narrow();
          let best: Match | undefined;
          for (let y = top; y <= bottom; y++)
            for (let x = left; x <= right; x++) {
              const a = y * (pw + 1) + x,
                b = a + w;
              const total = (sum[b + jump] - sum[a + jump] - sum[b] + sum[a]) >>> 0;
              if (!total) continue;
              const squared = (squares[b + jump] - squares[a + jump] - squares[b] + squares[a]) >>> 0;
              const mean = total / area;
              const variance = squared - total * mean;
              if (variance <= 0) continue;
              const norm = Math.sqrt(variance * t.variance);
              const start = y * pw + x;
              let estimate = 0;
              for (let k = 0; k < probes.length; k++) estimate += values[start + probes[k]];
              if ((estimate / probes.length - mean) * t.sum < norm * threshold * 0.78) continue;
              // Only exact zero-mean normalized correlation of the two
              // smoothed patches can accept a hit. Include all blank paper
              // through the prefix totals, skipping zero terms in the dot.
              work += ink.length;
              if (work > 750_000_000) throw narrow();
              let dot = 0;
              for (let k = 0; k < ink.length; k++) dot += ink[k] * values[start + offset[k]];
              const score = Math.min(1, (dot - mean * t.sum) / norm);
              if (score + 1e-12 < threshold || (best && score <= best.score)) continue;
              best = { x, y, width: w, height: h, score: Math.max(threshold, score), angle, scale };
            }
          if (best) {
            work += w * h * 10;
            if (work > 750_000_000) throw narrow();
            best.score *= detailScore(image, page, best.x, best.y);
            if (best.score + 1e-12 < threshold) continue;
            found.push(best);
            if (found.length > 50_000) throw narrow();
          }
        }
      }
    }
  // Suppress weaker poses at the same point. Prefer the original
  // orientation and scale in exact ties caused by symmetric symbols.
  found.sort(
    (a, b) =>
      b.score - a.score ||
      Math.abs(a.scale - 1) - Math.abs(b.scale - 1) ||
      Math.abs(a.angle) - Math.abs(b.angle),
  );
  const kept: Match[] = [];
  for (const hit of found) {
    if (kept.some((previous) => samePlace(hit, previous))) continue;
    kept.push(hit);
    if (kept.length > 3000) throw narrow();
  }
  return kept;
}
