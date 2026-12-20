import assert from "node:assert/strict";
import { chromium } from "playwright";

const url = process.env.FIELDSCALE_TEST_URL ?? "http://127.0.0.1:48236";
const browser = await chromium.launch({ channel: "msedge" });
const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const errors = [];

async function openApp() {
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  await page.locator("#rows").getByText("1,152 ft²", { exact: true }).waitFor();
  return page;
}

async function estimate(page, expected) {
  await page.locator("#showEstimate").click();
  const dialog = page.locator("#estimate");
  await dialog.locator("#working").getByText(expected, { exact: true }).waitFor();
  return dialog;
}

async function rawCheckpoints(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const query = indexedDB.open("fieldscale-recovery", 1);
      query.onsuccess = () => resolve(query.result);
      query.onerror = () => reject(query.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("checkpoints", "readonly");
        const query = tx.objectStore("checkpoints").getAll();
        tx.oncomplete = () => resolve(query.result);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  });
}

async function injectBrokenCheckpoints(page) {
  return page.evaluate(async () => {
    const { Recovery } = await import("/src/recovery.ts");
    const storage = new Recovery();
    const [valid] = await storage.list();
    const { json, pdf } = await storage.read(valid.id);
    const futureProject = { ...JSON.parse(json), version: 999 };
    await storage.claim(valid.project);
    await storage.save(
      valid.project,
      "Unsupported project schema",
      "Unsupported schema 999",
      JSON.stringify(futureProject),
      pdf,
    );
    await storage.save(valid.project, "Truncated newest record", "Unfinished write", json, pdf);

    const [newest, unsupported] = await storage.list();
    const { json: unsupportedJson } = await storage.read(unsupported.id);
    if (JSON.parse(unsupportedJson).version !== 999) throw Error("Fixture schema is unexpectedly supported");

    const db = await new Promise((resolve, reject) => {
      const query = indexedDB.open("fieldscale-recovery", 1);
      query.onsuccess = () => resolve(query.result);
      query.onerror = () => reject(query.error);
    });
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction("checkpoints", "readwrite");
        const store = tx.objectStore("checkpoints");
        const query = store.index("id").get(newest.id);
        query.onsuccess = () => store.put({ ...query.result, json: query.result.json.slice(0, 30) });
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
    return { valid, newest, unsupported };
  });
}

async function selectCheckpoint(page, label) {
  await page.locator("#backups").click();
  const checkpoint = page.locator("#checkpoint");
  const option = checkpoint.locator("option").filter({ hasText: label });
  await checkpoint.selectOption(await option.getAttribute("value"));
}

async function confirmFallback(page, accept, summary) {
  const prompt = page.waitForEvent("dialog");
  const confirm = page.locator("#confirm").click();
  const dialog = await prompt;
  const message = dialog.message();
  if (accept) await dialog.accept();
  else await dialog.dismiss();
  await confirm;
  assert.equal(dialog.type(), "confirm");
  assert.match(message, /Selected checkpoint is unavailable\. Recover .* instead\?/);
  assert.ok(message.includes(summary), `The prompt should describe the verified checkpoint: ${message}`);
  await page.locator("#dialog").waitFor({ state: "hidden" });
}

async function assertRestored(page, label) {
  assert.equal(await page.locator("#filename").innerText(), `${label} · Copy`);
  const restored = await estimate(page, "4");
  await restored.locator("#approved").getByText("4", { exact: true }).waitFor();
  assert.equal(await restored.getByRole("button", { name: "Revoke", exact: true }).count(), 4);
  assert.ok(await restored.locator("[data-action=final]").isEnabled());
}

try {
  let page = await openApp();
  const label = await page.locator("#filename").innerText();
  await page.locator("#showEstimate").click();
  const dialog = page.locator("#estimate");
  await dialog.locator("[data-action=example]").click();
  for (const name of ["Ready-mix concrete", "Floor finish", "Base trim", "Light fixtures"]) {
    await dialog
      .locator("tr")
      .filter({ hasText: name })
      .getByRole("button", { name: "Approve", exact: true })
      .click();
  }
  await dialog.locator("#approved").getByText("4", { exact: true }).waitFor();
  await dialog.locator("[data-action=close]").click();
  await page.locator("#backup").click();
  await page
    .locator("#saved")
    .getByText(/^Backup · /)
    .waitFor();

  const { valid, newest, unsupported } = await injectBrokenCheckpoints(page);
  const before = await rawCheckpoints(page);
  assert.equal(before[0].id, valid.id);
  assert.equal(JSON.parse(before[1].json).version, 999);
  assert.equal(before[1].id, unsupported.id);
  assert.equal(before[2].id, newest.id);
  assert.equal(before[2].json.length, 30);
  await page.close();

  page = await openApp();
  await selectCheckpoint(page, "Truncated newest record");
  await confirmFallback(page, false, valid.summary);
  assert.equal(await page.locator("#filename").innerText(), label);
  const unchanged = await estimate(page, "0");
  assert.equal(await unchanged.getByRole("button", { name: "Revoke", exact: true }).count(), 0);
  await unchanged.locator("[data-action=close]").click();

  await selectCheckpoint(page, "Truncated newest record");
  await confirmFallback(page, true, valid.summary);
  await assertRestored(page, label);
  await page.close();
  console.log(
    "Pass: truncated newest checkpoint required confirmation, and cancellation preserved the open drawing",
  );

  page = await openApp();
  await selectCheckpoint(page, "Unsupported project schema");
  await confirmFallback(page, true, valid.summary);
  await assertRestored(page, label);
  assert.deepEqual(await rawCheckpoints(page), before);
  assert.deepEqual(errors, []);
  console.log("Pass: unsupported project schema fell back to the last complete copy with four approvals");
  console.log("Pass: the original checkpoint and both damaged records are unchanged");
} finally {
  await browser.close();
}
