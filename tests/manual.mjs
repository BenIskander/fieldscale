import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const base = "http://127.0.0.1:48238/";
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const rows = page.locator("#rows");
const overlay = page.locator("#stage svg").first();
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("request", (request) => {
  if (/^https?:/.test(request.url()) && !request.url().startsWith(base)) errors.push(request.url());
});

async function quantity(value, unit) {
  const number = String(value).replace(/(\d)(?=(\d{3})+$)/g, "$1[,]?");
  const escapedUnit = unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await rows
    .getByText(new RegExp(`(?:^|[^\\d.,])${number}(?:[.]0+)?\\s*${escapedUnit}(?=$|[^\\w²³])`))
    .first()
    .waitFor();
}

async function imperial(area, volume) {
  await quantity(area, "ft²");
  await quantity(volume, "ft³");
  await quantity(134, "ft");
  await quantity(12, "ea");
}

async function view() {
  return overlay.evaluate((svg) => {
    const { a, b } = svg.getScreenCTM();
    return { angle: Math.round((Math.atan2(b, a) * 180) / Math.PI), scale: Math.hypot(a, b) };
  });
}

async function waitForViewBox(value) {
  await page.waitForFunction(
    (viewBox) => document.querySelector("#stage svg")?.getAttribute("viewBox") === viewBox,
    value,
  );
}

async function paperClick(x, y) {
  const position = await overlay.evaluate(
    (svg, [x, y]) => {
      const { x: clientX, y: clientY } = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM());
      return { clientX, clientY };
    },
    [x, y],
  );
  await page.mouse.click(position.clientX, position.clientY);
  const actual = await page.evaluate(() => window.lastManualPointer);
  assert.ok(actual, "A real pointer event should reach the stage");
  assert.ok(
    Math.hypot(actual.x - x, actual.y - y) < 3,
    `Pointer missed ${x}, ${y}: ${JSON.stringify(actual)}`,
  );
  return actual;
}

try {
  await page.goto(base);
  await page.locator("#stage canvas").first().waitFor();
  await imperial(1152, 576);
  assert.equal(await overlay.locator("circle[data-id]:not([data-index])").count(), 12);

  await rows.locator("[data-id]").first().click();
  const opening = page.locator("#details #openingWidth");
  assert.equal(Number(await opening.inputValue()), 8);
  await opening.fill("10");
  await page.locator("#applyEdit").click();
  await imperial(1140, 570);
  await page.locator("#undo").click();
  await imperial(1152, 576);
  await page.locator("#redo").click();
  await imperial(1140, 570);
  console.log("Pass: opening edit recalculated area and volume, with undo and redo");

  const initial = await view();
  await page.locator("#rotate").click();
  const rotated = await view();
  assert.equal((rotated.angle - initial.angle + 360) % 360, 90);
  await imperial(1140, 570);
  await page.locator("#zoomIn").click();
  const zoomed = await view();
  assert.ok(zoomed.scale > rotated.scale);
  await imperial(1140, 570);
  await page.locator("#zoomOut").click();
  assert.ok((await view()).scale < zoomed.scale);
  await imperial(1140, 570);
  await page.locator("#zoomIn").click();
  await page.locator("#fit").click();
  const fitted = await view();
  assert.equal(fitted.angle, rotated.angle);
  assert.ok(Math.abs(fitted.scale - rotated.scale) < 1e-6);
  await imperial(1140, 570);
  console.log(
    `Pass: rotated ${rotated.angle}°, zoomed ${(zoomed.scale / rotated.scale).toFixed(2)}×, and fit without changing quantities`,
  );

  const sheet = page.locator("#sheet");
  assert.deepEqual(
    await sheet.locator("option").evaluateAll((options) => options.map((option) => option.value)),
    ["1", "2", "3"],
  );
  await sheet.selectOption("2");
  await waitForViewBox("0 0 880 1360");
  await sheet.selectOption("3");
  await waitForViewBox("0 0 1440 1000");
  await sheet.selectOption("1");
  await imperial(1140, 570);
  await page.locator("#file").setInputFiles(fileURLToPath(new URL("../public/second.pdf", import.meta.url)));
  await page.waitForFunction(() => {
    const selector = document.querySelector("#sheet");
    return selector?.options.length === 1 && selector.options[0].label.includes("M-101");
  });
  await waitForViewBox("0 0 1440 1000");
  assert.equal((await view()).angle, 0);

  await page.evaluate(() => {
    document.querySelector("#stage").addEventListener(
      "pointerdown",
      (event) => {
        const svg = event.currentTarget.querySelector("svg");
        const actual = new DOMPoint(event.clientX, event.clientY).matrixTransform(
          svg.getScreenCTM().inverse(),
        );
        window.lastManualPointer = { x: actual.x, y: actual.y };
      },
      { capture: true },
    );
  });
  const [a, b, c, d] = [
    [300, 230],
    [660, 230],
    [660, 470],
    [300, 470],
  ];
  await page.locator("[data-tool=calibrate]").click();
  const baseline = [await paperClick(...a), await paperClick(...b)];
  await page.locator("#distance").fill("6 m");
  await page.locator("#confirm").click();
  await page.locator("[data-tool=verify]").click();
  const reference = [await paperClick(...a), await paperClick(...d)];
  await page.locator("#distance").fill("4 m");
  await page.locator("#confirm").click();

  await page.locator("[data-tool=area]").click();
  const corners = [];
  for (const point of [a, b, c, d]) corners.push(await paperClick(...point));
  await page.locator("#finish").click();
  await page.locator("#traceName").fill("Metric test area");
  await page.locator("#unit").selectOption("m");
  await page.locator("#confirm").click();
  const metricRow = rows.locator("[data-id]").filter({ hasText: "Metric test area" }).first();
  const metricText = await metricRow.innerText();
  assert.match(metricText, /Checked/u);
  const displayed = metricText.match(/(\d+(?:\.\d+)?)\s*m²/u);
  assert.ok(displayed, "The metric row should show an area in m²");
  const metresPerPoint = 6 / Math.hypot(baseline[1].x - baseline[0].x, baseline[1].y - baseline[0].y);
  const referenceLength =
    Math.hypot(reference[1].x - reference[0].x, reference[1].y - reference[0].y) * metresPerPoint;
  const maxMiss = Math.max(
    ...[
      [baseline, [a, b]],
      [reference, [a, d]],
      [corners, [a, b, c, d]],
    ].flatMap(([actual, expected]) =>
      actual.map(({ x, y }, i) => Math.hypot(x - expected[i][0], y - expected[i][1])),
    ),
  );
  assert.ok(
    Math.abs(referenceLength - 4) <= 0.05,
    `Vertical check should be within 0.05 m: ${referenceLength}`,
  );
  assert.ok(
    Math.abs(Number(displayed[1]) - 24) <= 0.25,
    `Metric area should be within 0.25 m²: ${displayed[1]}`,
  );
  assert.deepEqual(errors, []);
  const artifact = new URL("../.verify/manual.png", import.meta.url);
  await mkdir(new URL("../.verify/", import.meta.url), { recursive: true });
  await page.screenshot({ path: fileURLToPath(artifact) });
  console.log(
    `Pass: M-101 area ${displayed[1]} m², vertical check ${referenceLength.toFixed(3)} m, maximum pointer error ${maxMiss.toFixed(2)} paper points`,
  );
} finally {
  await browser.close();
}
