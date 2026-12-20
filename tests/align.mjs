import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.FIELDSCALE_TEST_URL ?? "http://127.0.0.1:48236";
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/alignment-test", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Alignment test</title>",
    }),
  );
  await page.goto(new URL("/alignment-test", base).href);
  await page.evaluate(async () => {
    const { alignSheets } = await import("/src/revision-view.ts");
    const bytes = new Uint8Array(await (await fetch("/sample.pdf")).arrayBuffer());
    globalThis.startAlignment = (oldPage = 1, newPage = 1) => {
      globalThis.result = "pending";
      void alignSheets(bytes, bytes, oldPage, newPage).then((value) => {
        globalThis.result = value;
      });
    };
    globalThis.startAlignment();
  });
  const dialog = page.locator(".fs-align");
  await dialog.locator("[data-side=old] canvas").waitFor();
  await dialog.locator("[data-zoom]").fill("2");
  const zoomedWidth = (await dialog.locator("[data-side=old] canvas").boundingBox()).width;
  await dialog.locator("[data-zoom]").fill("1");
  assert.ok(zoomedWidth > (await dialog.locator("[data-side=old] canvas").boundingBox()).width);
  const pick = async (side, x, y) => {
    const canvas = dialog.locator("[data-side=" + side + "] canvas");
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    assert.ok(box);
    await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  };
  const points = [
    [0.2, 0.2],
    [0.8, 0.2],
    [0.2, 0.8],
  ];
  for (const [x, y] of points) await pick("old", x, y);
  for (const [x, y] of [
    [0.2, 0.2],
    [0.8, 0.2],
    [0.25, 0.8],
  ])
    await pick("new", x, y);
  assert.equal(await dialog.locator("[data-accept]").isDisabled(), true);
  assert.match(await dialog.locator("[role=status]").innerText(), /Maximum 2 pt/);
  await dialog.locator("[data-reset]").click();
  for (const [x, y] of points) await pick("old", x, y);
  for (const [x, y] of points) await pick("new", x, y);
  assert.equal(await dialog.locator("[data-accept]").isEnabled(), true);
  await dialog.locator("[data-mode]").selectOption("changes");
  assert.equal(await dialog.locator(".fs-align-preview canvas").count(), 1);
  await dialog.locator("[data-mode]").selectOption("original");
  await dialog.locator("[data-mode]").selectOption("blend");
  await dialog.locator("[data-opacity]").fill("75");
  await dialog.locator("[data-accept]").click();
  const result = await page.evaluate(() => globalThis.result);
  assert.equal(result.pass, true);
  assert.ok(result.error <= 2);
  assert.ok(Math.abs(result.a - 1) < 0.02 && Math.abs(result.d - 1) < 0.02);
  await page.evaluate(() => globalThis.startAlignment(2, 2));
  await dialog.locator("[data-side=old] canvas").waitFor();
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => globalThis.result === null);
  assert.deepEqual(errors, []);
  console.log(
    "Alignment: verified real PDF landmarks, failed fit, reset, comparison modes, confirmation and rotated-page cancellation",
  );
} finally {
  await browser.close();
}
