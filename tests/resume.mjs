import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "msedge" });
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const url = "http://127.0.0.1:48238/";
const errors = [];

async function openApp() {
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  await quantities(page, "1,152", "576");
  return page;
}

async function quantities(page, area, volume) {
  const rows = page.locator("#rows");
  await rows.getByText(`${area} ft²`, { exact: true }).waitFor();
  await rows.getByText(`${volume} ft³`, { exact: true }).waitFor();
  await rows.getByText("134 ft", { exact: true }).waitFor();
  await rows.getByText("12 ea", { exact: true }).waitFor();
}

async function editOpening(page, current, changed) {
  await page.locator("#rows [data-id]").first().click();
  const width = page.locator("#openingWidth");
  assert.equal(Number(await width.inputValue()), current);
  await width.fill(String(changed));
  await page.locator("#applyEdit").click();
}

async function clickPaper(page, x, y) {
  const point = await page.locator("#stage svg").evaluate((svg, [x, y]) => {
    const result = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM());
    return { x: result.x, y: result.y };
  }, [x, y]);
  await page.mouse.click(point.x, point.y);
}

async function beginReference(page, tool, a, b, distance) {
  await page.locator(`[data-tool=${tool}]`).click();
  await clickPaper(page, ...a);
  await clickPaper(page, ...b);
  await page.locator("#distance").fill(distance);
}

try {
  let page = await openApp();
  const original = await page.locator("#filename").innerText();
  await editOpening(page, 8, 10);
  await quantities(page, "1,140", "570");
  await page.keyboard.press("Control+z");
  await quantities(page, "1,152", "576");
  await page.keyboard.press("Control+Shift+z");
  await quantities(page, "1,140", "570");
  const start = Date.now();
  await page.locator("#saved").getByText(/^Saved · /).waitFor({ timeout: 7000 });
  console.log(`Pass: keyboard undo and redo, autosaved in ${((Date.now() - start) / 1000).toFixed(2)} s`);

  await page.close();
  page = await openApp();
  await page.locator("#backups").click();
  await page.locator("#checkpoint").selectOption("0");
  assert.match(await page.locator("#checkpoint option").first().innerText(), /Willow Creek/);
  assert.equal(await page.locator("#summary").innerText(), "2 traces · Redo");
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  await quantities(page, "1,140", "570");
  assert.equal(await page.locator("#filename").innerText(), `${original} · Copy`);
  console.log("Pass: reopened from autosave into a separately labeled copy");

  await page.locator("#file").setInputFiles(fileURLToPath(new URL("../public/sample.pdf", import.meta.url)));
  await page.locator("#notice").getByText("This PDF is already open.", { exact: true }).waitFor();
  await quantities(page, "1,140", "570");
  console.log("Pass: blocked a repeated import of the current PDF");

  await beginReference(page, "verify", [180, 140], [180, 860], "40 ft");
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  await page.locator("#notice").getByText(/exceeds 0\.5%\. Recalibrate\./).waitFor();
  await page.locator("#scale").getByText(/Failed check/).waitFor();
  const failed = await page.locator("#inspectScale").innerText();
  await beginReference(page, "calibrate", [180, 140], [1140, 140], "40 ft");
  let warning;
  page.once("dialog", async (confirmation) => {
    warning = confirmation.message();
    await confirmation.dismiss();
  });
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  assert.match(warning ?? "", /Replace the current scale and clear its verification\? Recalculate 1 traces: Floor slab/);
  assert.equal(await page.locator("#inspectScale").innerText(), failed);
  await quantities(page, "1,140", "570");
  console.log(`Pass: ${failed}, warned which trace recalibration would affect, and preserved it on cancel`);

  await page.locator("#backup").click();
  await page.locator("#saved").getByText(/^Backup · /).waitFor();
  await editOpening(page, 10, 12);
  await quantities(page, "1,128", "564");
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      if (this.name === "checkpoints") {
        IDBObjectStore.prototype.add = add;
        throw new DOMException("Simulated backup quota failure", "QuotaExceededError");
      }
      return add.apply(this, args);
    };
  });
  await page.locator("#backup").click();
  await page.locator("#notice").getByText("Simulated backup quota failure", { exact: true }).waitFor();
  await page.locator("#saved").getByText(/^Save failed/).waitFor();
  await page.locator("#backups").click();
  const checkpoint = page.locator("#checkpoint");
  await checkpoint.waitFor();
  assert.equal(await checkpoint.locator("option").count(), 2);
  assert.match(await checkpoint.locator("option").nth(0).innerText(), /^★ .* · Copy · /);
  assert.doesNotMatch(await checkpoint.locator("option").nth(1).innerText(), /Copy/);
  await checkpoint.selectOption("0");
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  await quantities(page, "1,140", "570");
  assert.equal(await page.locator("#filename").innerText(), `${original} · Copy · Copy`);
  console.log("Pass: failed backup preserved the earlier named copy and original autosave");

  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
