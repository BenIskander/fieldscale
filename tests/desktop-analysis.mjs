import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright";

if (process.platform !== "win32") throw Error("Windows is required.");
const executablePath = resolve(process.env.FIELDSCALE_EXE ?? ".verify/installer/win-unpacked/Fieldscale.exe");
const notes = fileURLToPath(new URL("../.verify/notes.pdf", import.meta.url));
const root = await mkdtemp(join(tmpdir(), "fieldscale-analysis-"));
const errors = [],
  remote = [];
let app;
const expected = [
  "GENERAL NOTES - ELECTRICAL",
  "L-202: DO NOT DIM LIGHTS.",
  "L-202: DIM ALL LIGHTS.",
  "PROVIDE 1 1/4 IN CONDUIT.",
  "DETAIL 2/E-401 IS SUPERSEDED BY 3/E-402.",
  "LIGHTING SCHEDULE",
  "L-202: 8 FIXTURES.",
];
try {
  app = await _electron.launch({ executablePath, args: ["--user-data-dir=" + join(root, "profile")] });
  const page = await app.firstWindow();
  page.setDefaultTimeout(25000);
  const context = page.context();
  context.on("request", (r) => {
    if (/^https?:/i.test(r.url())) remote.push(r.url());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await context.setOffline(true);
  await page.locator("#rows").getByText("1,152 ft²", { exact: true }).waitFor();
  const before = await page.locator("#rows").textContent();
  await page.locator("[data-tool=search]").click();
  const search = (n) => page.locator('#symbolSearch [data-search="' + n + '"]');
  async function clickPaper(x, y) {
    const p = await page
      .locator("#stage svg")
      .first()
      .evaluate(
        (s, [x, y]) => {
          const q = new DOMPoint(x, y).matrixTransform(s.getScreenCTM());
          return { x: q.x, y: q.y };
        },
        [x, y],
      );
    await page.mouse.click(p.x, p.y);
  }
  await search("box").click();
  await clickPaper(282, 242);
  await clickPaper(318, 278);
  await search("run").click();
  await page.waitForFunction(
    () => document.querySelector("#symbolSearch [data-search=commit]")?.disabled === false,
    null,
    { timeout: 120000 },
  );
  const candidates = page.locator("#stage svg rect[data-candidate]");
  assert.equal(await candidates.count(), 14);
  assert.equal(await page.locator("#stage svg rect[data-candidate][data-state=existing]").count(), 12);
  assert.equal(await page.locator("#rows").textContent(), before);
  await search("close").click();
  await page.locator("#symbolSearch").waitFor({ state: "hidden" });
  console.log(
    "Pass: packaged offline symbol worker returned 14 candidates, 12 existing; closing made no changes",
  );
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
  }, notes);
  await page.locator("#open").click();
  await page
    .locator("#filename")
    .getByText(/notes\.pdf/i)
    .waitFor();
  await page.locator("#sheet").selectOption("2");
  await page.waitForFunction(() => document.querySelector("#foot")?.textContent?.includes("Page 2"));
  await page.locator("[data-tool=scope]").click();
  const panel = page.locator("#scopePanel");
  await panel.locator("[data-scope=ocr]").click();
  await panel
    .locator("#scopeStatus")
    .filter({ hasText: /text fragments|Reading failed|Unreadable/ })
    .waitFor({ timeout: 120000 });
  console.log("OCR status:", await panel.locator("#scopeStatus").innerText());
  for (const text of expected) {
    const note = panel
      .locator("[data-note]")
      .filter({ has: page.locator(".quote").filter({ hasText: text }) });
    await note.waitFor({ timeout: 120000 });
    assert.equal((await note.locator(".quote").innerText()).trim(), text);
    await note.locator("[data-scope=cite]").click();
    const citation = page.locator("#stage svg rect[data-citation]");
    assert.equal(await citation.getAttribute("data-citation"), "2");
    assert.ok(Number(await citation.getAttribute("width")) > 0);
    assert.ok(Number(await citation.getAttribute("height")) > 0);
    assert.match(await note.locator("[data-scope=cite]").innerText(), /OCR · Page 2/);
  }
  assert.equal(await page.locator("#rows [data-id]").count(), 0);
  await panel.locator("[data-scope=close]").click();
  assert.deepEqual(errors, []);
  assert.deepEqual(remote, []);
  console.log("Pass: seven page-2 OCR fragments cited without inferred takeoffs or remote requests");
} finally {
  if (app)
    try {
      await Promise.race([
        app.close(),
        new Promise((_, reject) => setTimeout(() => reject(Error("Close timeout")), 5000).unref()),
      ]);
    } catch {}
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
