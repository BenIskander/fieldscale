import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { strFromU8, unzipSync } from "fflate";
import { _electron } from "playwright";

const executablePath = process.env.FIELDSCALE_EXE;
if (!executablePath) throw Error("Set FIELDSCALE_EXE to the packaged executable.");
if (process.platform !== "win32") throw Error("Windows is required.");
const root = await mkdtemp(join(tmpdir(), "fieldscale-desktop-"));
const profile = join(root, "profile"),
  secondProfile = join(root, "second-profile");
const archive = join(root, "approved.fieldscale"),
  workbook = join(root, "final.xlsx");
const secondPdf = fileURLToPath(new URL("../public/second.pdf", import.meta.url));
const errors = [],
  external = [];
const apps = new Set();
async function launch(data, extra = []) {
  const app = await _electron.launch({
    executablePath: resolve(executablePath),
    args: ["--user-data-dir=" + data, ...extra],
  });
  apps.add(app);
  const page = await app.firstWindow();
  await page.context().setOffline(true);
  page.setDefaultTimeout(25000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  page.on("request", (r) => {
    const url = r.url();
    if (/^https?:/.test(url) && !/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(url)) external.push(url);
  });
  return { app, page };
}
async function saveDialog(app, path) {
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
  }, path);
}
async function openDialog(app, path) {
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
  }, path);
}
// Only invoke native dialog buttons belonging to this launched Electron PID.
// This fallback never sends global keyboard input.
function nativeConfirmFallback(pid) {
  const code = `
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root=[System.Windows.Automation.AutomationElement]::RootElement
$condition=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ProcessIdProperty,${pid})
$end=(Get-Date).AddSeconds(20)
while((Get-Date) -lt $end) {
 $windows=$root.FindAll([System.Windows.Automation.TreeScope]::Children,$condition)
 foreach($w in $windows) {
  if($w.Current.ClassName -ne '#32770' -and $w.Current.Name -notmatch '^(Confirm|Message from webpage)$') {continue}
  $buttons=$w.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
  foreach($b in $buttons) {
   if($b.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and $b.Current.Name -match '^(OK|Yes|Continue)$') {
    $pattern=$b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
    $pattern.Invoke()
    exit 0
   }
  }
 }
 Start-Sleep -Milliseconds 150
}`;
  return spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(code, "utf16le").toString("base64")],
    { windowsHide: true, stdio: "ignore" },
  );
}
async function confirmClick(app, locator) {
  const fallback = nativeConfirmFallback(app.process().pid);
  try {
    await locator.click();
  } finally {
    fallback.kill();
  }
}
const action = (p, n) => p.locator('#estimate [data-action="' + n + '"]');
const line = (p, n) => p.locator("#estimate tbody tr").filter({ hasText: n });
async function show(p) {
  await p.locator("#showEstimate").click();
  await p.locator("#estimate").waitFor();
}
async function closeEstimate(p) {
  await action(p, "close").click();
  await p.locator("#estimate").waitFor({ state: "hidden" });
}
async function totals(p, value) {
  assert.equal(await p.locator("#working").innerText(), value);
  assert.equal(await p.locator("#approved").innerText(), value);
}
async function closeApp(app) {
  await app.close();
  apps.delete(app);
}
async function fileReady(path) {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await stat(path)).size > 0) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("File was not saved: " + path);
}
try {
  const first = await launch(profile);
  const { app, page } = first;
  await page.locator("#rows").getByText("1,152 ft²", { exact: true }).waitFor();
  await show(page);
  await action(page, "example").click();
  for (const name of ["Ready-mix concrete", "Floor finish", "Base trim", "Light fixtures"]) {
    await line(page, name).locator("[data-action=approve]").click();
    await line(page, name).getByText("Approved", { exact: true }).waitFor();
  }
  await totals(page, "4");
  await closeEstimate(page);
  // Save the fully approved baseline before the revision.
  await saveDialog(app, archive);
  await page.locator("#saveProject").click();
  await fileReady(archive);
  const baseline = await readFile(archive);
  assert.equal(baseline.subarray(0, 8).toString(), "FIELDSCL");
  await saveDialog(app, workbook);
  await show(page);
  await action(page, "final").click();
  await fileReady(workbook);
  const zip = unzipSync(new Uint8Array(await readFile(workbook)));
  assert.match(strFromU8(zip["xl/workbook.xml"]), /name="Takeoff"/);
  const takeoff = strFromU8(zip["xl/worksheets/sheet2.xml"]);
  for (const [row, quantity] of ["22.4", "1267.2", "134", "12"].entries()) {
    assert.match(
      takeoff,
      new RegExp('<c r="D' + (row + 2) + '"[^>]* t="n"><v>' + quantity.replace(".", "[.]") + "</v></c>"),
    );
    assert.match(takeoff, new RegExp('<c r="F' + (row + 2) + '"[^>]*(?:></c>|/>)'));
  }
  await closeEstimate(page);
  await page.locator("#rows [data-id]").first().click();
  await page.locator("#openingWidth").fill("10");
  await confirmClick(app, page.locator("#applyEdit"));
  await page.locator("#rows").getByText("1,140 ft²", { exact: true }).waitFor();
  await show(page);
  assert.equal(await page.locator("#working").innerText(), "4");
  assert.equal(await page.locator("#approved").innerText(), "2");
  assert.ok(await action(page, "final").isDisabled());
  await closeEstimate(page);
  await page.locator("#saved").getByText(/Saved/).waitFor({ timeout: 30000 });
  console.log("Pass: packaged baseline approvals, actual archive/Excel files, revision approval holds");
  await closeApp(app);
  const reopened = await launch(secondProfile, [archive]);
  await reopened.page.locator("#filename").getByText(/Copy/).waitFor();
  await show(reopened.page);
  await totals(reopened.page, "4");
  assert.ok(await action(reopened.page, "final").isEnabled());
  await closeEstimate(reopened.page);
  await openDialog(reopened.app, secondPdf);
  await reopened.page.locator("#open").click();
  await reopened.page
    .locator("#filename")
    .getByText(/second/i)
    .waitFor();
  assert.equal(await reopened.page.locator("#rows [data-id]").count(), 0);
  console.log("Pass: archive command-line reopen and separate PDF through native Open");
  // Persist a count on the second PDF, then interrupt only this launched app.
  await reopened.page.locator("[data-tool=count]").click();
  const svg = reopened.page.locator("#stage svg").first();
  for (const [x, y] of [
    [300, 300],
    [340, 300],
    [380, 300],
  ]) {
    const pt = await svg.evaluate(
      (el, [x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(el.getScreenCTM());
        return { x: p.x, y: p.y };
      },
      [x, y],
    );
    await reopened.page.mouse.click(pt.x, pt.y);
  }
  await reopened.page.locator("#finish").click();
  await reopened.page.locator("#traceName").fill("Recovery count");
  await reopened.page.locator("#confirm").click();
  await reopened.page
    .locator("#rows")
    .getByText(/3\s*ea/)
    .waitFor();
  await reopened.page.locator("#saved").getByText(/Saved/).waitFor({ timeout: 30000 });
  const pid = reopened.app.process().pid;
  execFileSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  apps.delete(reopened.app);
  await new Promise((r) => setTimeout(r, 1500));
  const recovery = await launch(secondProfile);
  await recovery.page.locator("#backups").click();
  await recovery.page.locator("#checkpoint option").first().waitFor({ state: "attached" });
  await recovery.page.locator("#checkpoint").selectOption({ index: 0 });
  await recovery.page.locator("#confirm").click();
  await recovery.page.locator("#dialog").waitFor({ state: "hidden" });
  await recovery.page
    .locator("#rows")
    .getByText(/3\s*ea/)
    .waitFor();
  console.log("Pass: interrupted session recovered the second-project count");
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log("Pass: no external renderer requests or page errors observed");
} finally {
  for (const app of apps) {
    try {
      await Promise.race([
        app.close(),
        new Promise((_, reject) => setTimeout(() => reject(Error("Close timed out")), 5000).unref()),
      ]);
    } catch {
      try {
        execFileSync("taskkill.exe", ["/PID", String(app.process().pid), "/T", "/F"], {
          windowsHide: true,
          stdio: "ignore",
        });
      } catch {}
    }
  }
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
