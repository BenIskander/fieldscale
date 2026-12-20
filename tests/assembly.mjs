import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const base = process.env.FIELDSCALE_TEST_URL ?? "http://127.0.0.1:48238/";
const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 1050 } });
const page = await context.newPage();
page.setDefaultTimeout(8000);
const errors = [],
  dialogs = [];
function watch(p) {
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => {
    dialogs.push(d.message());
    return d.accept(d.type() === "prompt" ? "Slab assembly" : undefined);
  });
}
watch(page);
const action = (p, name) => p.locator('#estimate [data-action="' + name + '"]');
const line = (p, name) => p.locator("#estimate tbody tr").filter({ hasText: name });
async function show(p) {
  await p.locator("#showEstimate").click();
  await p.locator("#estimate").waitFor();
}
async function close(p) {
  await action(p, "close").click();
  await p.locator("#estimate").waitFor({ state: "hidden" });
}
async function chooseSource(p, name) {
  const value = await p
    .locator("#source option")
    .evaluateAll((opts, n) => opts.find((o) => o.textContent.includes(n))?.value, name);
  assert.notEqual(value, undefined);
  await p.locator("#source").selectOption(value);
}
try {
  await page.goto(base);
  await page.locator("#rows").getByText("1,152 ft²", { exact: true }).waitFor();
  await show(page);
  await action(page, "example").click();
  for (const name of ["Ready-mix concrete", "Floor finish", "Base trim"]) {
    await line(page, name).locator("[data-action=approve]").click();
    await line(page, name).getByText("Approved", { exact: true }).waitFor();
  }
  await action(page, "saveAssembly").click();
  await page.locator("#assemblies option").waitFor({ state: "attached" });
  assert.match(await page.locator("#assemblies option").innerText(), /Slab assembly v1 \(3\)/);
  await close(page);
  await page.locator("#rows [data-id]").filter({ hasText: "Floor slab" }).first().click();
  await page.locator("#fork").click();
  await page.locator("#forkName").fill("Annex slab");
  await page.locator("#forkWhy").fill("Separate slab scope");
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  await page.locator("#rows [data-id]").filter({ hasText: "Annex slab" }).first().waitFor();
  await show(page);
  assert.equal(await page.locator("#estimate tbody tr").count(), 4);
  await page
    .locator("#issues")
    .getByText(/Unlinked trace.*Annex slab/)
    .waitFor();
  await chooseSource(page, "Annex slab");
  await page.locator("#assemblies").selectOption("0");
  await action(page, "applyAssembly").click();
  await page
    .locator("#issues")
    .getByText(/Unlinked trace.*Annex slab/)
    .waitFor({ state: "hidden" });
  const added = line(page, "Annex slab");
  assert.equal(await added.count(), 3);
  for (const r of await added.all()) {
    assert.match(await r.innerText(), /Review/);
    assert.equal(await r.locator("[data-action=approve]").innerText(), "Approve");
  }
  assert.equal(await page.locator("#estimate tbody tr").count(), 7);
  console.log(
    "Pass: saved 3 approved components as assembly, forked unlinked trace and applied 3 unapproved lines",
  );
  await chooseSource(page, "Annex slab");
  await action(page, "applyAssembly").click();
  await page
    .locator("#estimateError")
    .getByText(/already linked/i)
    .waitFor();
  assert.equal(await page.locator("#estimate tbody tr").count(), 7);
  console.log("Pass: duplicate assembly application rejected without changing lines");
  await close(page);
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#saveProject").click()]);
  const archive = await readFile(await download.path());
  const restored = await context.newPage();
  restored.setDefaultTimeout(8000);
  watch(restored);
  await restored.goto(base);
  await restored.locator("#rows").getByText("1,152 ft²", { exact: true }).waitFor();
  await restored.locator("#file").setInputFiles({
    name: download.suggestedFilename(),
    mimeType: "application/octet-stream",
    buffer: archive,
  });
  await restored.locator("#filename").getByText(/Copy/).waitFor();
  await show(restored);
  assert.equal(await restored.locator("#assemblies option").count(), 1);
  assert.equal(await line(restored, "Annex slab").count(), 3);
  assert.equal(await restored.locator("#estimate tbody tr").count(), 7);
  assert.deepEqual(errors, []);
  console.log("Pass: archive reopened with assembly and linked lines intact");
} finally {
  await context.close();
  await browser.close();
}
