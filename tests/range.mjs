import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { unpack } from "../src/archive.ts";

const base = process.env.FIELDSCALE_TEST_URL ?? "http://127.0.0.1:48238/";
const pdf = await readFile(new URL("../.verify/symbols.pdf", import.meta.url));
const truth = JSON.parse(await readFile(new URL("../.verify/symbols.json", import.meta.url), "utf8"));
const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
// Keep the local server available while blocking external network traffic.
await context.route("**/*", (route) => {
  const url = new URL(route.request().url());
  return url.origin === new URL(base).origin ? route.continue() : route.abort();
});
try {
  const page = await context.newPage();
  const errors = [],
    external = [],
    dialogs = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(base).origin) external.push(r.url());
  });
  page.on("dialog", async (d) => {
    dialogs.push(d.message());
    await d.accept();
  });
  await page.goto(base);
  await page.locator("#stage canvas").waitFor();
  const file = page.locator("#file");
  await file.setInputFiles({ name: "symbols.pdf", mimeType: "application/pdf", buffer: pdf });
  await page.locator("#filename").filter({ hasText: "symbols.pdf" }).waitFor();
  const svg = page.locator("#stage svg").first();
  async function point(x, y) {
    const p = await svg.evaluate(
      (s, [x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(s.getScreenCTM());
        return { x: p.x, y: p.y };
      },
      [x, y],
    );
    await page.mouse.click(p.x, p.y);
  }
  async function sheet(n) {
    await page.waitForFunction((n) => document.querySelector("#sheet")?.value === String(n), n);
  }
  const panel = page.locator("#symbolSearch");
  const action = (name) => panel.locator("[data-search=" + name + "]");
  async function box() {
    const b = truth.reference;
    await point(b.x, b.y);
    await point(b.x + b.width, b.y + b.height);
    await panel
      .locator("#searchStatus")
      .filter({ hasText: /Template selected/ })
      .waitFor();
  }
  await page.locator("[data-tool=search]").click();
  await box();
  await panel.locator("[name=first]").fill("1");
  await panel.locator("[name=last]").fill("3");
  await panel.locator("[name=threshold]").fill("85");
  await panel.locator("[name=rotate]").check();
  await action("run").click();
  await action("commit").waitFor({ timeout: 30000 });
  assert.match(await panel.locator("#searchIncluded").innerText(), /11 of 11 included/);
  // Reject the identical symbol in the key before leaving sheet one.
  const legend = truth.annotations.find((a) => a.role === "legend");
  await point(...legend.centerPx.map((v) => v * 0.72));
  assert.match(await panel.locator("#searchIncluded").innerText(), /10 of 11 included/);
  await action("commit").click();
  await sheet(2);
  const schedule = truth.annotations.find((a) => a.role === "schedule");
  await point(...schedule.centerPx.map((v) => v * 0.72));
  assert.match(await panel.locator("#searchIncluded").innerText(), /9 of 11 included/);
  await action("commit").click();
  await sheet(3);
  assert.equal(await svg.locator("[data-candidate]").count(), 0);
  await action("commit").click();
  await panel.waitFor({ state: "hidden" });
  assert.match(dialogs.at(-1), /Confirm 9 new/);
  for (const [n, expected] of [
    [1, 6],
    [2, 3],
    [3, 0],
  ]) {
    await page.locator("#sheet").selectOption(String(n));
    await sheet(n);
    const row = page.locator("#rows [data-id]").filter({ hasText: "Light fixtures" });
    if (expected) await row.filter({ hasText: new RegExp(expected + "\\s*ea") }).waitFor();
    else {
      await row.waitFor({ state: "detached" });
      assert.equal(await row.count(), 0);
    }
  }
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#saveProject").click();
  const download = await downloadPromise;
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  const saved = Buffer.concat(chunks);
  const { project } = await unpack(saved);
  assert.equal(project.searches.length, 1);
  assert.equal(
    project.searches[0].sheets.flatMap((s) => s.items).filter((m) => m.state === "included").length,
    9,
  );
  assert.equal(project.sheets[3].items.length, 0);
  await page.reload();
  await page.locator("#stage canvas").waitFor();
  await page
    .locator("#file")
    .setInputFiles({ name: "restored.fieldscale", mimeType: "application/octet-stream", buffer: saved });
  await page
    .locator("#filename")
    .filter({ hasText: /symbols|restored/ })
    .waitFor();
  await page.locator("#sheet").selectOption("1");
  await sheet(1);
  await page.locator("#rows").getByText("Light fixtures").first().waitFor();
  // A blank-sheet scan must produce no counts, and cancel must discard a running scan.
  await page.locator("[data-tool=search]").click();
  await box();
  await context.setOffline(true);
  await panel.locator("[name=first]").fill("3");
  await panel.locator("[name=last]").fill("3");
  await action("run").click();
  await action("commit").waitFor({ timeout: 30000 });
  assert.match(await panel.locator("#searchIncluded").innerText(), /0 of 0 included/);
  await action("close").click();
  await context.setOffline(false);
  await panel.waitFor({ state: "hidden" });
  await page.locator("#sheet").selectOption("1");
  await sheet(1);
  await page.locator("[data-tool=search]").click();
  await box();
  await panel.locator("[name=last]").fill("3");
  await panel.locator("[name=rotate]").check();
  await action("run").click();
  await action("cancel").click();
  await panel
    .locator("#searchStatus")
    .filter({ hasText: /canceled/i })
    .waitFor();
  assert.equal(await action("commit").isVisible(), false);
  await action("close").click();
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(
    "Range: 9 installed counts, two exclusions, forced sheet review, blank scan, cancellation, archive round trip; local assets only",
  );
} finally {
  await context.close();
  await browser.close();
}
