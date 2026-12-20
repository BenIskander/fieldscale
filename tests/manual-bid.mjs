import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const base = process.env.FIELDSCALE_TEST_URL ?? "http://127.0.0.1:48238/";
const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 1050 } });
const errors = [];
const page = await context.newPage();
page.setDefaultTimeout(8000);
function watch(p) {
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.accept());
  p.on("request", (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) errors.push(r.url());
  });
}
watch(page);
const row = (p, name) => p.locator("#rows [data-id]").filter({ hasText: name }).first();
const action = (p, name) => p.locator('#estimate [data-action="' + name + '"]');
const line = (p, name) => p.locator("#estimate tbody tr").filter({ hasText: name });
async function show(p) {
  await p.locator("#showEstimate").click();
  await p.locator("#estimate").waitFor();
}
async function clickPaper(p, x, y) {
  const pos = await p
    .locator("#stage svg")
    .first()
    .evaluate(
      (svg, [x, y]) => {
        const q = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM());
        return { x: q.x, y: q.y };
      },
      [x, y],
    );
  await p.mouse.click(pos.x, pos.y);
}
async function totals(p, expected) {
  assert.equal(await p.locator("#working").innerText(), expected);
  assert.equal(await p.locator("#approved").innerText(), expected);
}
try {
  await page.goto(base);
  await row(page, "Light fixtures").waitFor();
  await row(page, "Light fixtures").click();
  await page.locator("#remove").click();
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  assert.equal(await row(page, "Light fixtures").count(), 0);
  await page.locator("[data-tool=count]").click();
  for (const y of [260, 380, 740]) for (const x of [300, 540, 780, 1020]) await clickPaper(page, x, y);
  await page.locator("#finish").click();
  await page.locator("#traceName").fill("Light fixtures");
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  assert.match(await row(page, "Light fixtures").innerText(), /12\s*ea/);
  assert.equal(await page.locator("#stage svg circle[data-id]:not([data-index])").count(), 12);
  console.log("Pass: replaced demo count using 12 individual paper clicks");
  await show(page);
  await action(page, "example").click();
  assert.equal(await page.locator("#working").innerText(), "4");
  for (const name of ["Ready-mix concrete", "Floor finish", "Base trim", "Light fixtures"]) {
    await line(page, name).locator("[data-action=approve]").click();
    await line(page, name).locator("[data-action=approve]").getByText("Revoke").waitFor();
  }
  await totals(page, "4");
  for (const [name, quantity] of [
    ["Ready-mix concrete", "22.4 CY"],
    ["Floor finish", "1,267.2 SF"],
    ["Base trim", "134 LF"],
    ["Light fixtures", "12 EA"],
  ]) {
    await line(page, name).getByText(quantity, { exact: true }).first().waitFor();
  }
  assert.ok(await action(page, "final").isEnabled());
  await action(page, "close").click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#saveProject").click()]);
  assert.match(download.suggestedFilename(), /\.fieldscale$/);
  const archive = await readFile(await download.path());
  await page.locator("#sheet").selectOption("2");
  await page.waitForFunction(
    () => document.querySelector("#stage svg")?.getAttribute("viewBox") === "0 0 880 1360",
  );
  await show(page);
  await line(page, "Ready-mix concrete").locator("[data-action=source]").click();
  await page.locator("#estimate").waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.querySelector("#sheet")?.value === "1");
  assert.match(await page.locator("#sheet option:checked").innerText(), /A-101/);
  assert.match(await page.locator("#details").innerText(), /Floor slab|Measurement details/);
  const selected = await row(page, "Floor slab").getAttribute("data-id");
  assert.ok(selected);
  assert.ok((await page.locator('#stage svg [data-id="' + selected + '"][data-index]').count()) >= 4);
  console.log("Pass: source navigation returned to A-101 and highlighted slab vertices");
  const reopened = await context.newPage();
  reopened.setDefaultTimeout(8000);
  watch(reopened);
  await reopened.goto(base);
  await row(reopened, "Light fixtures").waitFor();
  await reopened.locator("#file").setInputFiles({
    name: download.suggestedFilename(),
    mimeType: "application/octet-stream",
    buffer: archive,
  });
  await reopened.locator("#filename").getByText(/Copy/).waitFor();
  await show(reopened);
  await totals(reopened, "4");
  assert.ok(await action(reopened, "final").isEnabled());
  assert.equal(await reopened.locator("#estimate tbody tr").count(), 4);
  console.log("Pass: downloaded approved archive reopened with four approvals");
  assert.deepEqual(errors, []);
} finally {
  await context.close();
  await browser.close();
}
