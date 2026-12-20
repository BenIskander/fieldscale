import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (req) => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith("http://127.0.0.1:48238/"))
      errors.push(req.url());
  });
  await page.goto("http://127.0.0.1:48238/");
  await page.locator("canvas").first().waitFor({ state: "visible" });
  await page
    .getByText(/Fieldscale/i)
    .first()
    .waitFor();
  assert.deepEqual(errors, []);
  console.log("Pass: local production viewer and PDF canvas");
} finally {
  await browser.close();
}
