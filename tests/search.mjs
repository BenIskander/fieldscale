import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.FIELDSCALE_TEST_URL ?? "http://127.0.0.1:48238/";
const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 1050 } });
const page = await context.newPage();
page.setDefaultTimeout(20000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept());
const search = (name) => page.locator('#symbolSearch [data-search="' + name + '"]');
const markers = () => page.locator("#stage svg rect[data-candidate]");
async function clickPaper(x, y) {
  const q = await page
    .locator("#stage svg")
    .first()
    .evaluate(
      (svg, [x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM());
        return { x: p.x, y: p.y };
      },
      [x, y],
    );
  await page.mouse.click(q.x, q.y);
}
async function selectBox() {
  await search("box").click();
  await clickPaper(282, 242);
  await clickPaper(318, 278);
}
async function candidates() {
  return markers().evaluateAll((nodes) =>
    nodes.map((n) => ({
      x: +n.getAttribute("x"),
      y: +n.getAttribute("y"),
      width: +n.getAttribute("width"),
      height: +n.getAttribute("height"),
      state: n.getAttribute("data-state"),
      score: +n.getAttribute("data-score"),
    })),
  );
}
const center = (m) => ({ x: m.x + m.width / 2, y: m.y + m.height / 2 });
function nearest(list, x, y) {
  return list.reduce((best, m) =>
    Math.hypot(center(m).x - x, center(m).y - y) < Math.hypot(center(best).x - x, center(best).y - y)
      ? m
      : best,
  );
}
async function toggle(m) {
  const p = center(m);
  await clickPaper(p.x, p.y);
}
async function run() {
  await search("run").click();
  await search("commit").waitFor({ state: "visible" });
  await page.waitForFunction(
    () => document.querySelector("#symbolSearch [data-search=commit]")?.disabled === false,
    null,
    { timeout: 120000 },
  );
}
try {
  await page.goto(base);
  await page.locator("#rows [data-id]").filter({ hasText: "Light fixtures" }).first().click();
  await page.locator("#remove").click();
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  await page.locator("[data-tool=search]").click();
  await search("run").waitFor();
  await selectBox();
  await run();
  let raw = await candidates();
  console.log(
    "Raw candidates:",
    raw.length,
    JSON.stringify(raw.map((m) => ({ ...center(m), state: m.state, score: m.score }))),
  );
  assert.ok(raw.length >= 12);
  const legends = raw.filter((m) => center(m).x > 1150);
  assert.ok(legends.length >= 1, "Expected legend candidates");
  for (const m of legends) await toggle(m);
  raw = await candidates();
  assert.equal(raw.filter((m) => m.state === "included").length, 12);
  // Exercise a manual exclusion and restoration on a real fixture.
  const installed = nearest(
    raw.filter((m) => m.state === "included"),
    300,
    260,
  );
  await toggle(installed);
  assert.equal((await candidates()).filter((m) => m.state === "included").length, 11);
  await search("miss").click();
  await toggle(installed);
  const reviewed = await candidates();
  assert.equal(reviewed.filter((m) => m.state === "included").length, 12);
  assert.equal(reviewed.length, 15);
  await search("commit").click();
  await page.locator("#symbolSearch").waitFor({ state: "hidden" });
  await page
    .locator("#rows [data-id]")
    .filter({ hasText: "Light fixtures" })
    .getByText(/12\s*ea/)
    .waitFor();
  await page.locator("[data-tool=search]").click();
  await selectBox();
  await run();
  const repeat = await candidates();
  const states = {};
  for (const m of repeat) states[m.state] = (states[m.state] ?? 0) + 1;
  console.log("Rescan:", JSON.stringify({ raw: repeat.length, states }));
  assert.equal(repeat.filter((m) => m.state === "existing").length, 12);
  assert.equal(repeat.filter((m) => m.state === "excluded").length, 2);
  assert.equal(repeat.filter((m) => m.state === "included").length, 0);
  await search("close").click();
  await page.locator("#showEstimate").click();
  await page.locator("#estimate [data-action=example]").click();
  assert.equal(await page.locator("#working").innerText(), "4");
  await page
    .locator("#estimate tbody tr")
    .filter({ hasText: "Light fixtures" })
    .getByText("12 EA", { exact: true })
    .waitFor();
  await page.locator("#estimate [data-action=close]").click();
  // A sheet change must cancel any unfinished search.
  await page.locator("[data-tool=search]").click();
  await selectBox();
  await search("run").click();
  await page.locator("#sheet").selectOption("2");
  await page.locator("#symbolSearch").waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
  console.log("Pass: review, commit, rescan, quantities and sheet-switch cancellation");
} finally {
  await context.close();
  await browser.close();
}
