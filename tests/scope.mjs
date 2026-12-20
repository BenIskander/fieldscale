import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { PDFDocument } from "pdf-lib";
import { unpack } from "../src/archive.ts";

const base = process.env.FIELDSCALE_TEST_URL ?? "http://127.0.0.1:48238/";
const pdf = await readFile(new URL("../.verify/notes.pdf", import.meta.url));
const document = await PDFDocument.load(pdf);
assert.equal(document.getPageCount(), 3);
const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const expected = [
  [
    "GENERAL NOTES - MECHANICAL",
    "P-101: DO NOT INSULATE.",
    "P-101: INSULATE ALL PIPE.",
    "MAINTAIN 1 1/2 IN CLEARANCE AT VALVES.",
    "USE 3/4 IN SUPPORT RODS.",
    "DETAIL 4/A-502 IS SUPERSEDED BY 6/A-503.",
    "EQUIPMENT SCHEDULE",
    "L-201: 12 FIXTURES.",
  ],
  [
    "GENERAL NOTES - ELECTRICAL",
    "L-202: DO NOT DIM LIGHTS.",
    "L-202: DIM ALL LIGHTS.",
    "PROVIDE 1 1/4 IN CONDUIT.",
    "DETAIL 2/E-401 IS SUPERSEDED BY 3/E-402.",
    "LIGHTING SCHEDULE",
    "L-202: 8 FIXTURES.",
  ],
];
await context.route("**/*", (route) =>
  new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort(),
);
try {
  const page = await context.newPage();
  const errors = [],
    external = [];
  const confirmations = [];
  page.on("dialog", async (d) => {
    confirmations.push(d.message());
    await d.accept();
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(base).origin) external.push(r.url());
  });
  await page.goto(base);
  await page.locator("#stage canvas").waitFor();
  await page.locator("#file").setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: pdf });
  await page.locator("#filename").filter({ hasText: "notes.pdf" }).waitFor();
  // Scope review must leave the takeoff list unchanged.
  const before = await page.locator("#rows").innerText();
  const panel = page.locator("#scopePanel");
  const action = (name) => panel.locator("[data-scope=" + name + "]");
  const note = (text) =>
    panel.locator("[data-note]").filter({ has: page.locator(".quote").filter({ hasText: text }) });
  async function checkNotes(index, source) {
    for (const text of expected[index]) {
      const item = note(text);
      await item.waitFor({ timeout: 120000 });
      assert.equal((await item.locator(".quote").innerText()).trim(), text);
      await item.locator("[data-scope=cite]").click();
      const citation = page.locator("#stage svg rect[data-citation]");
      assert.equal(await citation.getAttribute("data-citation"), String(index + 1));
      assert.match(await item.locator("[data-scope=cite]").innerText(), new RegExp(source));
    }
    const negative = note(expected[index][1]);
    const conflict = note(expected[index][2]);
    const superseded = note(expected[index][index === 0 ? 5 : 4]);
    assert.match(await negative.locator(".flags").innerText(), /Negation/);
    assert.match(await negative.locator(".flags").innerText(), /conflict/i);
    assert.match(await conflict.locator(".flags").innerText(), /conflict/i);
    assert.match(await superseded.locator(".flags").innerText(), /Superseded/i);
    assert.equal(await negative.locator("[data-scope=trace]").isDisabled(), true);
    assert.equal(await superseded.locator("[data-scope=trace]").isDisabled(), true);
  }
  await page.locator("[data-tool=scope]").click();
  await checkNotes(0, "PDF");
  assert.equal(await page.locator("#rows").innerText(), before);
  await note(expected[0][4]).locator("[data-scope=dismiss]").click();
  assert.match(await note(expected[0][4]).innerText(), /dismissed/i);
  // Explicitly verify the schedule note, then place a single manual count.
  await note(expected[0][7]).locator("[data-scope=trace]").click();
  await panel.waitFor({ state: "detached" });
  assert.match(confirmations.at(-1), /No quantity will be inferred/);
  const svg = page.locator("#stage svg").first();
  const pt = await svg.evaluate((s) => {
    const p = new DOMPoint(400, 850).matrixTransform(s.getScreenCTM());
    return { x: p.x, y: p.y };
  });
  await page.mouse.click(pt.x, pt.y);
  await page.locator("#finish").click();
  await page.locator("#traceName").fill("Manually verified fixture");
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  const row = page.locator("#rows [data-id]").filter({ hasText: "Manually verified fixture" });
  assert.match(await row.innerText(), /1\s*ea/);
  await page.locator("#showSourceNote").click();
  assert.equal(await page.locator("#stage svg [data-citation]").getAttribute("data-citation"), "1");
  const manualRows = await page.locator("#rows").innerText();
  await page.locator("#sheet").selectOption("2");
  await page.waitForFunction(() => document.querySelector("#foot")?.textContent?.includes("Page 2"));
  await page.locator("[data-tool=scope]").click();
  await panel.locator("[data-scope=ocr]").click();
  await checkNotes(1, "OCR");
  assert.equal(await page.locator("#rows [data-id]").count(), 0);
  await panel.locator("[data-scope=close]").click();
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#saveProject").click();
  const download = await downloadPromise;
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  const { project } = await unpack(Buffer.concat(chunks));
  assert.equal(project.scope.filter((item) => item.status === "dismissed").length, 1);
  const traced = project.scope.find((item) => item.status === "traced");
  assert.equal(traced.citation.text, "L-201: 12 FIXTURES.");
  assert.equal(traced.citation.page, 1);
  assert.equal(traced.citation.source, "PDF");
  assert.equal(project.sheets[1].items.length, 1);
  assert.equal(project.sheets[1].items[0].id, traced.trace);
  assert.equal(project.sheets[1].items[0].points.length, 1);
  await page.locator("#showEstimate").click();
  await page.locator("#estimate").waitFor();
  assert.equal(await page.locator("#estimate tbody tr").count(), 0);
  await page.locator("#estimate [data-action=close]").click();
  await page.locator("#sheet").selectOption("1");
  await row.waitFor();
  assert.equal(await page.locator("#rows").innerText(), manualRows);
  await row.click();
  await page.locator("#remove").click();
  await page.locator("#confirm").click();
  await page.locator("[data-tool=scope]").click();
  await note(expected[0][7]).waitFor();
  assert.equal(await note(expected[0][7]).locator("[data-scope=trace]").isEnabled(), true);
  await action("close").click();
  await page.locator("#sheet").selectOption("3");
  await page.waitForFunction(() => document.querySelector("#foot")?.textContent?.includes("Page 3"));
  await page.locator("[data-tool=scope]").click();
  await panel.locator("[data-scope=ocr]").click();
  await panel
    .locator("#scopeStatus")
    .filter({ hasText: /Unreadable scan or blank page/i })
    .waitFor({ timeout: 120000 });
  assert.equal(await panel.locator("[data-note]").count(), 0);
  assert.equal(await page.locator("#rows [data-id]").count(), 0);
  await panel.locator("[data-scope=close]").click();
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(
    "Scope: eight native and seven OCR citations; exclusions, conflicts, deletion and blank OCR verified.",
  );
  assert.equal(await page.locator("#rows").innerText(), before);
} finally {
  await context.close();
  await browser.close();
}
