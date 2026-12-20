import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const base = process.env.FIELDSCALE_TEST_URL ?? "http://127.0.0.1:48236";
const pdf = await readFile(new URL("../.verify/symbols.pdf", import.meta.url));
const truth = JSON.parse(await readFile(new URL("../.verify/symbols.json", import.meta.url), "utf8"));
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  await page.route("**/fullset-test", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Full-size symbol test</title>",
    }),
  );
  await page.goto(new URL("/fullset-test", base).href);
  const result = await page.evaluate(
    async ({ bytes, region }) => {
      const { scan } = await import("/src/scan.ts");
      const options = {
        page: 1,
        region,
        first: 1,
        last: 3,
        threshold: 0.85,
        angles: [0, 90, 180, 270],
        scales: [1],
        ppi: 100,
      };
      const start = performance.now();
      const results = await scan(Uint8Array.from(bytes), options, new AbortController().signal, () => {});
      const elapsed = performance.now() - start;
      const controller = new AbortController();
      let abortTime,
        rejected = false,
        returned = false;
      try {
        await scan(Uint8Array.from(bytes), options, controller.signal, (p) => {
          if (p.tile >= 1 && !controller.signal.aborted) {
            abortTime = performance.now();
            controller.abort(new DOMException("Test cancellation", "AbortError"));
          }
        });
        returned = true;
      } catch (error) {
        rejected = error.name === "AbortError";
      }
      return {
        results,
        elapsed,
        rejected,
        returned,
        cancelMs: abortTime === undefined ? null : performance.now() - abortTime,
      };
    },
    { bytes: [...pdf], region: truth.reference },
  );
  console.log("Scan ms:", result.elapsed.toFixed(1), "cancel ms:", result.cancelMs?.toFixed(1));
  for (const resultPage of result.results) {
    console.log(
      "Page",
      resultPage.page,
      "tiles",
      resultPage.tiles,
      "hits",
      resultPage.hits.map((h) => ({
        x: +(h.x + h.width / 2).toFixed(2),
        y: +(h.y + h.height / 2).toFixed(2),
        score: +h.score.toFixed(4),
        angle: h.angle,
      })),
    );
  }
  let falsePositives = 0;
  for (const resultPage of result.results) {
    const expected = truth.annotations.filter((a) => a.page === resultPage.page && a.role !== "distractor");
    for (const annotation of expected) {
      const [x, y] = annotation.centerPx.map((v) => v * 0.72);
      const nearby = resultPage.hits.filter(
        (h) => Math.hypot(h.x + h.width / 2 - x, h.y + h.height / 2 - y) <= 5,
      );
      assert.equal(nearby.length, 1, "Expected exactly one hit at " + annotation.centerPx);
    }
    for (const hit of resultPage.hits) {
      const x = hit.x + hit.width / 2,
        y = hit.y + hit.height / 2;
      if (!expected.some((a) => Math.hypot(x - a.centerPx[0] * 0.72, y - a.centerPx[1] * 0.72) <= 5)) {
        falsePositives++;
        console.warn("False positive", { page: resultPage.page, x, y, score: hit.score });
      }
    }
  }
  assert.deepEqual(
    result.results.map((p) => p.page),
    [1, 2, 3],
  );
  assert.equal(result.rejected, true);
  assert.equal(result.returned, false);
  assert.ok(result.cancelMs !== null && result.cancelMs < 1000, "Cancellation exceeded one second");
  console.log(
    "Strict zero-false-positive benchmark:",
    falsePositives ? "FAIL" : "PASS",
    "FP:",
    falsePositives,
  );
  assert.equal(falsePositives, 0, "Strict .85 benchmark: unexpected false positives");
} finally {
  await browser.close();
}
