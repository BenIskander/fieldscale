import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { pack, unpack } from "../src/archive.ts";
import { approve, sampleBook } from "../src/estimate.ts";
import { seed } from "../src/project.ts";

const base = process.env.FIELDSCALE_TEST_URL ?? "http://127.0.0.1:48238/";
const pdf = new Uint8Array(await readFile(new URL("../public/sample.pdf", import.meta.url)));
const hash = createHash("sha256").update(pdf).digest("hex");
const sheet = {
  page: 1,
  width: 1440,
  height: 1000,
  transform: JSON.stringify([[0, 0, 1440, 1000], 0, 1]),
  label: "A-101",
  zones: [],
  items: [],
};
const project = {
  version: 1,
  id: crypto.randomUUID(),
  label: "Previous Willow Creek",
  hash,
  revision: "Original",
  sheets: { 1: sheet },
  events: [],
};
seed(project, sheet);
project.book = sampleBook(sheet.items[0], sheet.items[1]);
for (const line of project.book.lines) approve(project, line.id);
const archive = await pack(project, pdf);
const original = JSON.stringify(project);
const revised = Buffer.concat([pdf, Buffer.from("\n% Revised issue\n")]);
const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
try {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base);
  await page.locator("#stage canvas").waitFor();
  await page
    .locator("#file")
    .setInputFiles({ name: "Willow Creek revised.pdf", mimeType: "application/pdf", buffer: revised });
  await page.locator("#filename").filter({ hasText: "Willow Creek revised.pdf" }).waitFor();
  const svg = page.locator("#stage svg").first();
  async function point(x, y) {
    const p = await svg.evaluate(
      (el, [x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(el.getScreenCTM());
        return { x: p.x, y: p.y };
      },
      [x, y],
    );
    await page.mouse.click(p.x, p.y);
  }
  for (const [tool, a, b, distance] of [
    ["calibrate", [180, 140], [1140, 140], "40 ft"],
    ["verify", [180, 140], [180, 860], "30 ft"],
  ]) {
    await page.locator("[data-tool=" + tool + "]").click();
    await point(...a);
    await point(...b);
    await page.locator("#distance").fill(distance);
    await page.locator("#confirm").click();
    await page.locator("#dialog").waitFor({ state: "hidden" });
  }
  await page.locator("#revision").click({ trial: true });
  await page.locator("#previous").setInputFiles({
    name: "previous.fieldscale",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(archive),
  });
  const flow = page.locator("dialog").filter({ hasText: "Review drawing revision" });
  await flow.locator("[data-fields] input").fill("Addendum 02");
  await flow.locator("[data-next]").click();
  const align = page.locator(".fs-align");
  await align.locator("[data-side=old] canvas").waitFor();
  for (const side of ["old", "new"]) {
    const canvas = align.locator("[data-side=" + side + "] canvas");
    for (const [x, y] of [
      [0.2, 0.2],
      [0.8, 0.2],
      [0.2, 0.8],
    ]) {
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
    }
  }
  await align.locator("[data-accept]").click();
  await flow.locator("[data-fields] select").first().waitFor();
  const decisions = flow.locator("[data-fields] select");
  assert.equal(await decisions.count(), 2);
  await decisions.nth(0).selectOption("retain");
  await decisions.nth(1).selectOption("retrace");
  await flow.locator("[data-next]").click();
  await flow.waitFor({ state: "hidden" });
  await page.locator("#rows").getByText("Floor slab").first().waitFor();
  assert.equal(await page.locator("#rows").getByText("Light fixtures").count(), 0);
  await page.locator("#showEstimate").click();
  const estimate = page.locator("#estimate");
  await estimate.waitFor();
  assert.match(await estimate.locator("#issues").innerText(), /Retrace.*Light fixtures/);
  assert.equal(await estimate.locator("[data-action=final]").isDisabled(), true);
  const retained = estimate.locator("tbody tr").filter({ hasText: "Floor finish" });
  await retained.waitFor();
  assert.match(await retained.innerText(), /Review/);
  assert.doesNotMatch(await retained.innerText(), /Approved/);
  assert.equal(JSON.stringify(project), original);
  assert.equal(JSON.stringify((await unpack(archive)).project), original);
  assert.deepEqual(errors, []);
  console.log(
    "Revision: retained quantities require review, retrace blocks handoff, prior archive unchanged",
  );
} finally {
  await context.close();
  await browser.close();
}
