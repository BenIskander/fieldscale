import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";

const url = process.env.FIELDSCALE_TEST_URL ?? "http://127.0.0.1:48236";
let browser;

before(async () => {
  browser = await chromium.launch({
    executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    headless: true,
  });
});

after(async () => {
  await browser?.close();
});

async function prepare(page) {
  await page.route("**/recovery-test-page", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Recovery tests</title>",
    }),
  );
  await page.goto(new URL("/recovery-test-page", url).href);
  await page.evaluate(async () => {
    const { Recovery } = await import("/src/recovery.ts");
    globalThis.recovery = new Recovery();
    globalThis.save = (count, { named = false, bytes = [37, 80, 68, 70], project = "plan" } = {}) =>
      recovery.save(
        project,
        `Save ${count}`,
        `Notes ${count}`,
        JSON.stringify({ count }),
        Uint8Array.from(bytes),
        named,
      );
    globalThis.raw = async (name, mode, work) => {
      const opening = indexedDB.open("fieldscale-recovery", 1);
      const db = await new Promise((resolve, reject) => {
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(opening.error);
      });
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(name, mode);
          const request = work(tx.objectStore(name));
          tx.oncomplete = () => resolve(request.result);
          tx.onabort = () => reject(tx.error);
        });
      } finally {
        db.close();
      }
    };
  });
}

test("retains 10 autosaves per project, preserves named backups and shares PDF bytes", async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await prepare(page);
    await assert.rejects(
      page.evaluate(() => save(0)),
      /Start an editing session/,
    );
    await page.evaluate(async () => {
      await recovery.claim("plan");
      await recovery.claim("second");
      await save(0, { named: true });
      await save(0, { project: "second" });
      await save(1, { bytes: [1] });
      await Promise.all(Array.from({ length: 12 }, (_, index) => save(index + 2)));
      await save(14, { named: true, bytes: [14] });
    });
    const checkpoints = await page.evaluate(() => recovery.list());
    assert.deepEqual(
      checkpoints.filter((entry) => entry.project === "plan" && !entry.named).map((entry) => entry.label),
      Array.from({ length: 10 }, (_, index) => `Save ${13 - index}`),
    );
    assert.equal(checkpoints.filter((entry) => entry.named).length, 2);
    assert.equal(checkpoints.filter((entry) => entry.project === "second").length, 1);
    assert.equal(await page.evaluate(() => raw("sources", "readonly", (store) => store.count())), 2);
    const automatic = checkpoints.find((entry) => entry.label === "Save 13");
    await assert.rejects(
      page.evaluate((id) => recovery.remove(id), automatic.id),
      /Only named/,
    );
    assert.deepEqual(
      await page.evaluate(async (id) => {
        const { json, pdf } = await recovery.read(id);
        return [JSON.parse(json), Array.from(pdf)];
      }, automatic.id),
      [{ count: 13 }, [37, 80, 68, 70]],
    );
    await page.evaluate((id) => recovery.remove(id), checkpoints[0].id);
    assert.equal(await page.evaluate(() => raw("sources", "readonly", (store) => store.count())), 1);
    const sharedNamed = checkpoints.find((entry) => entry.named && entry.label === "Save 0");
    await page.evaluate((id) => recovery.remove(id), sharedNamed.id);
    assert.equal(await page.evaluate(() => raw("sources", "readonly", (store) => store.count())), 1);
  } finally {
    await context.close();
  }
});

test("rejects stale writes across tabs and allows an explicit new claim", async () => {
  const context = await browser.newContext();
  try {
    const oldTab = await context.newPage();
    const newTab = await context.newPage();
    await prepare(oldTab);
    await prepare(newTab);
    await oldTab.evaluate(() => recovery.claim("plan"));
    await oldTab.evaluate(() => save(1));
    await newTab.evaluate(() => recovery.claim("plan"));
    await newTab.evaluate(() => save(2));
    await assert.rejects(
      oldTab.evaluate(() => save(3)),
      /Another editing session/,
    );
    await oldTab.evaluate(() => recovery.claim("plan"));
    await oldTab.evaluate(() => save(4));
    assert.deepEqual(await newTab.evaluate(async () => (await recovery.list()).map((entry) => entry.label)), [
      "Save 4",
      "Save 2",
      "Save 1",
    ]);
  } finally {
    await context.close();
  }
});

test("preserves the last checkpoint after an aborted write or quota error", async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await prepare(page);
    await page.evaluate(async () => {
      await recovery.claim("plan");
      await save(1);
    });
    await assert.rejects(
      page.evaluate(async () => {
        const add = IDBObjectStore.prototype.add;
        IDBObjectStore.prototype.add = function (...args) {
          const request = add.apply(this, args);
          if (this.name === "checkpoints")
            request.addEventListener("success", () => this.transaction.abort());
          return request;
        };
        try {
          await save(2, { named: true, bytes: [2] });
        } finally {
          IDBObjectStore.prototype.add = add;
        }
      }),
      /transaction was aborted/,
    );
    await assert.rejects(
      page.evaluate(async () => {
        const add = IDBObjectStore.prototype.add;
        IDBObjectStore.prototype.add = function (...args) {
          if (this.name === "checkpoints")
            throw new DOMException("Simulated disk full", "QuotaExceededError");
          return add.apply(this, args);
        };
        try {
          await save(3, { bytes: [3] });
        } finally {
          IDBObjectStore.prototype.add = add;
        }
      }),
      /QuotaExceededError/,
    );
    assert.equal(await page.evaluate(() => raw("sources", "readonly", (store) => store.count())), 1);
    assert.deepEqual(
      await page.evaluate(async () => {
        const entries = await recovery.list();
        return Promise.all(
          entries.map(async (entry) => JSON.parse((await recovery.read(entry.id)).json).count),
        );
      }),
      [1],
    );
    await page.evaluate(() => save(4));
    assert.equal((await page.evaluate(() => recovery.list()))[0].label, "Save 4");
  } finally {
    await context.close();
  }
});

test("rejects truncated checkpoints, unsupported formats, missing sources and damaged PDFs", async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await prepare(page);
    const ids = await page.evaluate(async () => {
      await recovery.claim("plan");
      for (let count = 1; count <= 5; count++) await save(count, { bytes: [count] });
      const [damaged, missing, unsupported, truncated, valid] = await raw(
        "checkpoints",
        "readonly",
        (store) => store.getAll(),
      ).then((entries) => entries.reverse());
      await raw("sources", "readwrite", (store) => store.put(Uint8Array.of(0), damaged.source));
      await raw("sources", "readwrite", (store) => store.delete(missing.source));
      await raw("checkpoints", "readwrite", (store) => store.put({ ...unsupported, version: 999 }));
      await raw("checkpoints", "readwrite", (store) => store.put({ ...truncated, json: "{" }));
      return {
        damaged: damaged.id,
        missing: missing.id,
        unsupported: unsupported.id,
        truncated: truncated.id,
        valid: valid.id,
      };
    });
    await assert.rejects(
      page.evaluate((id) => recovery.read(id), ids.damaged),
      /PDF fingerprint failed/,
    );
    await assert.rejects(
      page.evaluate((id) => recovery.read(id), ids.missing),
      /PDF is missing/,
    );
    await assert.rejects(
      page.evaluate((id) => recovery.read(id), ids.unsupported),
      /Unsupported recovery checkpoint/,
    );
    await assert.rejects(
      page.evaluate((id) => recovery.read(id), ids.truncated),
      /checkpoint checksum failed/,
    );
    assert.equal(await page.evaluate(async (id) => (await recovery.read(id)).json, ids.valid), '{"count":1}');
    assert.equal(await page.evaluate(async () => (await recovery.list()).length), 5);
  } finally {
    await context.close();
  }
});
