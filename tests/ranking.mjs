import assert from "node:assert/strict";
import { chromium } from "playwright";
const base = process.env.FIELDSCALE_TEST_URL ?? "http://127.0.0.1:48238/";
const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 1050 } });
const page = await context.newPage();
page.setDefaultTimeout(20000);
const errors = [],
  external = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept());
page.on("request", (r) => {
  if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) external.push(r.url());
});
const search = (n) => page.locator('#symbolSearch [data-search="' + n + '"]');
const learn = (n) => page.locator('#symbolSearch [data-learn="' + n + '"]');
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
async function box() {
  await search("box").click();
  await clickPaper(282, 242);
  await clickPaper(318, 278);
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
async function open() {
  await page.locator("[data-tool=search]").click();
  await search("run").waitFor();
}
async function learning() {
  const details = page.locator("#symbolSearch details#learning");
  await details.locator("summary").click();
}
const storage = () => page.evaluate(() => localStorage.getItem("fieldscale.rank.v1"));
try {
  await page.goto(base);
  await page.locator("#rows").getByText("1,152 ft²", { exact: true }).waitFor();
  await page.locator("#rows [data-id]").filter({ hasText: "Light fixtures" }).first().click();
  await page.locator("#remove").click();
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  await open();
  await learning();
  assert.equal(await page.locator("#useRank").isChecked(), false);
  assert.ok(await page.locator("#useRank").isDisabled());
  assert.equal(await storage(), null);
  await box();
  await run();
  assert.equal(await markers().count(), 14);
  assert.equal(await page.locator("rect[data-rank]").count(), 0);
  // Exclude both schedule symbols as reviewed negative examples.
  await clickPaper(1210, 213);
  await clickPaper(1210, 264);
  assert.equal(await page.locator("rect[data-candidate][data-state=excluded]").count(), 2);
  assert.equal(await page.locator("rect[data-candidate][data-state=included]").count(), 12);
  await search("commit").click();
  await page.locator("#symbolSearch").waitFor({ state: "hidden" });
  await page.locator("[data-tool=search]").click();
  await learning();
  await learn("train").click();
  const model = await storage();
  assert.ok(model, "Training must store a local model");
  await page
    .locator("#modelState")
    .getByText(/model|trained|ready/i)
    .waitFor();
  // No ranking until explicitly enabled.
  assert.equal(await page.locator("#useRank").isChecked(), false);
  await box();
  await run();
  assert.equal(await page.locator("rect[data-rank]").count(), 0);
  await search("close").click();
  await open();
  await learning();
  await page.locator("#useRank").check();
  await context.setOffline(true);
  await box();
  await run();
  const ranked = await page.locator("rect[data-candidate][data-rank]").count();
  assert.equal(ranked, 14);
  assert.equal(await page.locator("rect[data-candidate][data-state=existing]").count(), 12);
  assert.equal(
    (await page
      .locator("#rows")
      .getByText(/12\s*ea/)
      .count()) > 0,
    true,
  );
  await search("close").click();
  await context.setOffline(false);
  // Invalid local data must be ignored without changing existing counts.
  await page.evaluate(() => localStorage.setItem("fieldscale.rank.v1", '{"version":999}'));
  await open();
  await learning();
  assert.ok(await page.locator("#useRank").isDisabled());
  assert.equal(await page.locator("#useRank").isChecked(), false);
  await box();
  await run();
  assert.equal(await page.locator("rect[data-candidate][data-rank]").count(), 0);
  assert.equal(await page.locator("rect[data-candidate][data-state=existing]").count(), 12);
  await search("close").click();
  await open();
  await learning();
  await learn("reset").click();
  assert.equal(await storage(), null);
  await search("close").click();
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log("Pass: opt-in ranking, reviewed training, offline rescan, invalid fallback and reset");
} finally {
  await context.close();
  await browser.close();
}
