import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.FIELDSCALE_TEST_URL ?? "http://127.0.0.1:48238/";
const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
const stage = page.locator("#stage svg").first();
const tool = (name) => page.locator("[data-tool=" + name + "]").click();
const row = (name) => page.locator("#rows [data-id]").filter({ hasText: name }).first();
async function clickPoint(x, y) {
  const p = await stage.evaluate(
    (svg, [x, y]) => {
      const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM());
      return { x: p.x, y: p.y };
    },
    [x, y],
  );
  await page.mouse.click(p.x, p.y);
}
async function points(list) {
  for (const p of list) await clickPoint(...p);
}
async function quantity(name, unit, expected, tolerance) {
  const text = await row(name).innerText();
  const match = text.match(new RegExp("([\\d,]+(?:\\.\\d+)?)\\s*" + unit));
  assert.ok(match, text);
  const actual = Number(match[1].replaceAll(",", ""));
  assert.ok(Math.abs(actual - expected) <= tolerance, name + ": expected " + expected + ", got " + actual);
}
async function add(kind, name, list, depth) {
  await tool(kind);
  await points(list);
  await page.locator("#finish").click();
  await page.locator("#traceName").fill(name);
  if (depth) await page.locator("#newDepth").fill(depth);
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  await row(name).waitFor();
}
async function region(a, b, start, end, label, checkStart, checkEnd, checkLabel) {
  await tool("region");
  await points([a, b, start, end]);
  await page.locator("#distance").fill(label);
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  await tool("verify");
  await points([checkStart, checkEnd]);
  await page.locator("#distance").fill(checkLabel);
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
}
try {
  await page.goto(base);
  await stage.waitFor();
  await add("count", "Test count", [
    [240, 600],
    [260, 620],
    [280, 640],
  ]);
  assert.match(await row("Test count").innerText(), /3\s*ea/);
  await add("polyline", "Test length", [
    [220, 590],
    [340, 590],
    [340, 710],
  ]);
  assert.match(await row("Test length").innerText(), /(?:10|9\.\d+|10\.\d+)\s*ft/);
  await add(
    "volume",
    "Test volume",
    [
      [220, 590],
      [340, 590],
      [340, 710],
      [220, 710],
    ],
    "6 in",
  );
  await quantity("Test volume", "ft³", 12.5, 0.5);
  await row("Test volume").click();
  await page.locator("#cut").click();
  await points([
    [250, 620],
    [290, 620],
    [290, 660],
    [250, 660],
  ]);
  await page.locator("#finish").click();
  assert.match(await page.locator("#details").innerText(), /Opening 1/);
  await quantity("Test volume", "ft³", (25 - 1600 / 576) * 0.5, 0.6);
  await page.locator("#undo").click();
  assert.doesNotMatch(await page.locator("#details").innerText(), /Opening 1/);
  await page.locator("#redo").click();
  await row("Test volume").click();
  assert.match(await page.locator("#details").innerText(), /Opening 1/);
  console.log("Pass: count, length, volume, cutout, undo and redo");
  await page.locator("#sheet").selectOption("2");
  await page.waitForFunction(
    () => document.querySelector("#stage svg")?.getAttribute("viewBox") === "0 0 880 1360",
  );
  await tool("area");
  await points([
    [200, 300],
    [400, 300],
    [400, 500],
    [200, 500],
  ]);
  await page.locator("#finish").click();
  await page.locator("#traceName").fill("Uncalibrated test");
  await page.locator("#confirm").click();
  await page
    .locator("#error")
    .filter({ hasText: /Uncalibrated/i })
    .waitFor();
  await page.locator("#close").click();
  await page.locator("#cancel").click();
  assert.equal(await row("Uncalibrated test").count(), 0);
  console.log("Pass: uncalibrated area rejected");
  await page.locator("#sheet").selectOption("3");
  await region([130, 210], [630, 550], [160, 240], [400, 240], "10 ft", [160, 270], [400, 270], "10 ft");
  await region([830, 250], [1210, 510], [860, 280], [980, 280], "10 ft", [860, 310], [980, 310], "10 ft");
  await add("area", "Region one area", [
    [180, 320],
    [420, 320],
    [420, 440],
    [180, 440],
  ]);
  await add("area", "Region two area", [
    [880, 350],
    [1000, 350],
    [1000, 410],
    [880, 410],
  ]);
  for (const name of ["Region one area", "Region two area"]) {
    const text = await row(name).innerText();
    const value = text.match(/([\d.]+)\s*ft²/);
    assert.ok(value, text);
    assert.ok(Math.abs(Number(value[1]) - 50) < 2, text);
    assert.match(text, /Checked/);
  }
  await tool("area");
  await points([
    [500, 320],
    [900, 320],
    [900, 400],
    [500, 400],
  ]);
  await page.locator("#finish").click();
  await page.locator("#traceName").fill("Cross region");
  await page.locator("#confirm").click();
  await page
    .locator("#error")
    .filter({ hasText: /scale viewport|scale region|boundary|cross/i })
    .waitFor();
  await page.locator("#close").click();
  await page.locator("#cancel").click();
  assert.equal(await row("Cross region").count(), 0);
  console.log("Pass: two independently checked scales, area quantities and cross-region rejection");
  await page.locator("#backup").click();
  await page
    .locator("#saved")
    .filter({ hasText: /Backup/ })
    .waitFor();
  await page.reload();
  await page.locator("#backups").click();
  const checkpoint = page.locator("#checkpoint option").filter({ hasText: "★" }).first();
  await checkpoint.waitFor({ state: "attached" });
  await page.locator("#checkpoint").selectOption(await checkpoint.getAttribute("value"));
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  await page.locator("#sheet").selectOption("3");
  await row("Region one area").waitFor();
  await row("Region two area").waitFor();
  assert.deepEqual(errors, []);
  console.log("Pass: named backup recovered after reload with mixed-scale measurements");
} finally {
  await context.close();
  await browser.close();
}
