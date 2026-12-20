import assert from "node:assert/strict";
import { chromium } from "playwright";

const url = process.env.FIELDSCALE_TEST_URL ?? "http://127.0.0.1:48236";
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  for (const density of [1, 2]) {
    const context = await browser.newContext({ deviceScaleFactor: density });
    try {
      const page = await context.newPage();
      await page.route("**/viewer-test-page", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Viewer tests</title>",
        }),
      );
      await page.goto(new URL("/viewer-test-page", url).href);
      const result = await page.evaluate(async () => {
        const { Viewer } = await import("/src/viewer.ts");
        const host = document.createElement("div");
        Object.assign(host.style, {
          width: "900px",
          height: "650px",
          position: "relative",
          overflow: "hidden",
        });
        document.body.append(host);
        const viewer = new Viewer(
          host,
          () => {},
          () => {},
        );
        const sample = new Uint8Array(await (await fetch("/sample.pdf")).arrayBuffer());
        const second = new Uint8Array(await (await fetch("/second.pdf")).arrayBuffer());
        const length = sample.byteLength;
        await viewer.open(sample);
        const original = [viewer.page, viewer.count, viewer.width, viewer.height];
        const labels = [await viewer.sheetLabel()];
        await viewer.go(2);
        labels.push(await viewer.sheetLabel());
        const crop = JSON.parse(viewer.transform);
        const errors = [];
        for (const angle of [90, 180, 270, 360]) {
          viewer.rotate();
          for (const zoom of [1, 2.3, 0.65]) {
            viewer.fit();
            viewer.magnify(zoom);
            for (const xy of [
              [0, 0],
              [100, 200],
              [viewer.width * 0.71, viewer.height * 0.83],
            ]) {
              const screen = new DOMPoint(...xy).matrixTransform(viewer.overlay.getScreenCTM());
              const point = viewer.point({ clientX: screen.x, clientY: screen.y });
              errors.push(Math.hypot(point.x - xy[0], point.y - xy[1]));
            }
          }
        }
        viewer.fit();
        const canvas = host.querySelector("canvas");
        const before = canvas.toDataURL();
        let bad = false;
        try {
          await viewer.open(new Uint8Array([1, 2, 3]));
        } catch {
          bad = true;
        }
        const preserved = viewer.page === 2 && canvas.toDataURL() === before;
        // Force a page rendering failure and check that the old page stays intact.
        const pg = await viewer.doc.getPage(3);
        const render = pg.render;
        pg.render = () => {
          throw new Error("Test render failure");
        };
        let failedPage = false;
        try {
          await viewer.go(3);
        } catch {
          failedPage = true;
        }
        pg.render = render;
        const preservedPage = viewer.page === 2 && canvas.toDataURL() === before;
        await viewer.go(3);
        labels.push(await viewer.sheetLabel());
        await Promise.all([viewer.open(sample), viewer.open(second)]);
        labels.push(await viewer.sheetLabel());
        const current = viewer.pdfPage;
        const getTextContent = current.getTextContent;
        current.getTextContent = async () => ({ items: [{ str: "A-101" }, { str: "A-102" }] });
        labels.push(await viewer.sheetLabel());
        current.getTextContent = getTextContent;
        const concurrent = [viewer.page, viewer.count, viewer.transform, viewer.width];
        viewer.magnify(12);
        await new Promise((resolve) => setTimeout(resolve, 700));
        return {
          original,
          crop,
          labels,
          maxError: Math.max(...errors),
          bad,
          preserved,
          failedPage,
          preservedPage,
          concurrent,
          size: [canvas.width, canvas.height],
          inputIntact: sample.byteLength === length,
        };
      });
      assert.deepEqual(result.original, [1, 3, 1440, 1000]);
      assert.deepEqual(result.crop, [[40, 60, 1400, 940], 90, 1]);
      assert.deepEqual(result.labels, ["A-101", "Page 2", "A-501", "M-101", "Page 1"]);
      assert.ok(result.maxError < 1e-8, `Round trip error ${result.maxError}`);
      assert.ok(
        result.bad && result.preserved && result.failedPage && result.preservedPage && result.inputIntact,
      );
      assert.equal(result.concurrent[1], 1);
      assert.equal(result.concurrent[3], 1440);
      assert.ok(result.size.every((n) => n > 0 && n <= 4096));
      console.log(`Density ${density}: round trips, failures, concurrency and raster limit passed`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
