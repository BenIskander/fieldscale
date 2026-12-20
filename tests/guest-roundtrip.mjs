import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { _electron } from "playwright";

assert.equal(process.env.USERNAME?.toLowerCase(), "wdagutilityaccount");
const executablePath = join(process.env.LOCALAPPDATA, "Programs", "Fieldscale", "Fieldscale.exe");
const root = join(process.env.USERPROFILE, "Documents", "FixtureChecks");
mkdirSync(root, { recursive: true });
const step = process.argv[2];
assert.ok(["create", "recover", "upgraded"].includes(step));
const errors = [];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFile = async (path) => {
  for (let i = 0; i < 80; i++) {
    if (existsSync(path) && statSync(path).size > 0) return;
    await delay(100);
  }
  throw Error("Expected file " + path);
};
for (const id of ["One", "Two"]) {
  const path = join(root, id + ".fieldscale");
  const approved = id === "One" ? "4" : "1";
  const profile = join(process.env.APPDATA, "Fieldscale", "Lifecycle" + id);
  const app = await _electron.launch({
    executablePath,
    args: ["--user-data-dir=" + profile, ...(step === "upgraded" ? [path] : [])],
    timeout: 25000,
  });
  let killed = false;
  try {
    const p = await app.firstWindow();
    p.setDefaultTimeout(12000);
    p.on("pageerror", (e) => errors.push(String(e)));
    p.on("request", (r) => {
      if (/^https?:/.test(r.url())) errors.push("External request");
    });
    const button = (name) => p.locator("#estimate [data-action=" + name + "]");
    const show = () => p.click("#showEstimate");
    const saveTo = (file) =>
      app.evaluate(({ dialog }, file) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
      }, file);
    await p.locator("#stage canvas").waitFor();
    if (step === "create") {
      if (id === "One") {
        await show();
        await button("example").click();
      } else {
        const pdf = join("C:/FieldscaleInput/qa/public", "second.pdf");
        await app.evaluate(({ dialog }, pdf) => {
          dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [pdf] });
        }, pdf);
        await p.click("#open");
        await p
          .locator("#filename")
          .getByText(/second/i)
          .waitFor();
        await p.click("[data-tool=count]");
        for (const x of [300, 340, 380]) {
          const [a, b] = await p.locator("#stage svg").evaluate((el, x) => {
            const q = new DOMPoint(x, 300).matrixTransform(el.getScreenCTM());
            return [q.x, q.y];
          }, x);
          await p.mouse.click(a, b);
        }
        await p.click("#finish");
        await p.fill("#traceName", "Room sensors");
        await p.click("#confirm");
        await show();
        await button("add").click();
        await p.locator(".fs-line-editor [name=outputUnit]").selectOption("EA");
        await p.click(".fs-line-editor button[type=submit]");
        await p.click(".fs-line-editor button[type=submit]");
        await p
          .locator("#estimate tbody tr")
          .filter({ hasText: "Room sensors" })
          .getByText("3 EA", { exact: true })
          .first()
          .waitFor();
      }
      for (let i = 0; i < (id === "One" ? 4 : 1); i++) await button("approve").nth(i).click();
      assert.equal(await p.innerText("#approved"), approved);
      await button("close").click();
      await saveTo(path);
      await p.click("#saveProject");
      await waitFile(path);
      await p.locator("#saved").getByText(/Saved/).waitFor();
      await delay(350);
      console.log(step, id, approved, "saved before interruption");
      execFileSync("taskkill.exe", ["/PID", String(app.process().pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
      killed = true;
      await delay(850);
    } else {
      if (step === "recover") {
        await p.locator("#resume").waitFor();
        await p.click("#backups");
        await p.click("#confirm");
      }
      await p.locator("#filename").getByText(/Copy/).waitFor();
      await show();
      assert.equal(await p.innerText("#approved"), approved);
      assert.equal(await button("final").isEnabled(), true);
      const file = join(root, id + "-" + step + ".xlsx");
      await saveTo(file);
      await button("final").click();
      await waitFile(file);
      const zip = unzipSync(readFileSync(file));
      assert.match(strFromU8(zip["xl/workbook.xml"]), /name="Takeoff"/);
      const sheet = strFromU8(zip["xl/worksheets/sheet2.xml"]);
      const quantities = id === "One" ? ["22.4", "1267.2", "134", "12"] : ["3"];
      for (const [index, value] of quantities.entries()) {
        const row = index + 2;
        assert.match(
          sheet,
          new RegExp('<c r="D' + row + '"[^>]* t="n"><v>' + value.replace(".", "[.]") + "</v></c>"),
        );
        assert.match(sheet, new RegExp('<c r="F' + row + '"[^>]*(?:></c>|/>)'));
      }
      console.log(step, id, approved, "reopened and verified Excel");
    }
  } finally {
    if (!killed) await app.close();
  }
}
assert.deepEqual(errors, []);
console.log("PASS", step);
