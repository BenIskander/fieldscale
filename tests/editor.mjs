import assert from "node:assert/strict";
import { chromium } from "playwright";
const url = process.env.FIELD_SCALE_URL ?? "http://127.0.0.1:48238/";
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1600, height: 1050 } });
page.setDefaultTimeout(7000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept(d.type() === "prompt" ? "Baseline" : undefined));
const action = (name, root = page) => root.locator('[data-action="' + name + '"]');
const editor = () => page.locator(".fs-line-editor");
const field = (name) => editor().locator('[name="' + name + '"]');
const row = (name) => page.locator("#estimate tbody tr").filter({ hasText: name });
async function confirmEditor() {
  await editor().locator("button[type=submit]").click();
  await editor().getByRole("button", { name: "Confirm changes" }).click();
  await editor().waitFor({ state: "detached" });
}
async function show() {
  await page.locator("#showEstimate").click();
  await page.locator("#estimate").waitFor();
}
async function close() {
  await action("close").click();
  await page.locator("#estimate").waitFor({ state: "hidden" });
}
try {
  await page.goto(url);
  await page.locator("#rows").getByText("1,152 ft²", { exact: true }).waitFor();
  await show();
  await action("example").click();
  await row("Floor finish").waitFor();
  // Duplicate a line using the same trace, basis, component and name.
  await action("add").click();
  await field("name").fill("Floor finish");
  await field("basis").selectOption("area");
  await confirmEditor();
  await page
    .locator("#estimateError")
    .getByText(/already linked/i)
    .waitFor();
  assert.equal(await row("Floor finish").count(), 1);
  console.log("Pass: duplicate scope prevented");
  // Add a reusable labor quantity.
  await action("add").click();
  await field("name").fill("Installation labor");
  await field("component").selectOption("labor");
  await field("outputUnit").selectOption("HR");
  await field("consumption").fill("0.5");
  await field("trade").fill("Electrical");
  await field("division").fill("26");
  await field("template").check();
  await confirmEditor();
  await row("Installation labor").waitFor();
  assert.match(await row("Installation labor").innerText(), /HR/);
  await action("edit", row("Installation labor")).click();
  await field("consumption").fill("-1");
  await editor().locator("button[type=submit]").click();
  assert.match(await editor().locator("[data-error]").innerText(), /consumption/i);
  await field("consumption").fill("0.5");
  await field("useOverride").check();
  await field("amount").fill("100");
  await field("author").fill("Reviewer");
  await field("reason").fill("Measured on site");
  await confirmEditor();
  assert.match(await row("Installation labor").innerText(), /Override 100/);

  await action("edit", row("Installation labor")).click();
  await editor().getByRole("button", { name: "Restore measured quantity" }).click();
  await confirmEditor();
  assert.doesNotMatch(await row("Installation labor").innerText(), /Override 100/);
  assert.match(await row("Installation labor").innerText(), /HR/);
  console.log("Pass: invalid quantity and audited override/restore");
  await action("add").click();
  await field("preset").selectOption("0");
  assert.equal(await field("consumption").inputValue(), "0.5");
  assert.equal(await field("useOverride").isChecked(), false);
  assert.equal(await field("component").inputValue(), "labor");
  await editor().getByRole("button", { name: "Cancel" }).click();
  console.log("Pass: template copies quantity inputs");
  await action("snapshot").click();
  await page.locator("#compare").selectOption("0");
  assert.match(await row("Installation labor").innerText(), /Previously/);
  await action("edit", row("Installation labor")).click();
  await field("consumption").fill("0.6");
  await confirmEditor();
  assert.match(await row("Installation labor").innerText(), /Previously/);

  console.log("Pass: snapshot comparison retains prior values");
  await close();
  await page.locator("#rows [data-id]").first().click();
  await page.locator("#remove").click();
  assert.match(await page.locator("#dialog").innerText(), /Ready-mix concrete/);
  assert.match(await page.locator("#dialog").innerText(), /Installation labor/);
  await page.locator("#close").click();
  assert.equal((await page.locator("#rows [data-id]").count()) > 0, true);
  await page.locator("#remove").click();
  await page.locator("#confirm").click();
  await page.locator("#dialog").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#rows").getByText("Floor slab").count(), 0);
  await show();
  assert.equal(await row("Installation labor").count(), 0);
  assert.equal(await row("Ready-mix concrete").count(), 0);
  assert.equal(await row("Light fixtures").count(), 1);
  await close();
  await page.locator("#undo").click();
  await show();
  assert.equal(await row("Installation labor").count(), 1);
  await close();
  assert.deepEqual(errors, []);
  console.log("Pass: linked deletion disclosure, cancel, deliberate removal and undo");
} finally {
  await browser.close();
}
