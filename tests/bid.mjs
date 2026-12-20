import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const url = "http://127.0.0.1:48238/";
const browser = await chromium.launch({ channel: "msedge" });
const context = await browser.newContext({ viewport: { width: 1600, height: 1050 } });
const errors = [];

async function openPage() {
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  await page.locator("#rows").getByText("1,152 ft²", { exact: true }).waitFor();
  return page;
}

const action = (estimate, name) => estimate.locator(`[data-action=${name}]`);

async function show(page) {
  await page.locator("#showEstimate").click();
  const estimate = page.locator("#estimate");
  await estimate.waitFor();
  return estimate;
}

async function hide(estimate) {
  await action(estimate, "close").click();
  await estimate.waitFor({ state: "hidden" });
}

async function counts(estimate, working, approved) {
  await estimate.locator("#working").getByText(working, { exact: true }).waitFor();
  await estimate.locator("#approved").getByText(approved, { exact: true }).waitFor();
}

async function pressApprove(estimate, name) {
  const line = estimate.locator("tr").filter({ hasText: name });
  await line.getByRole("button", { name: "Approve", exact: true }).click();
  await line.getByRole("button", { name: "Revoke", exact: true }).waitFor();
}

async function clickDownload(page, button) {
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  assert.equal(await download.failure(), null);
  return download;
}

async function checkSameNameImport(page) {
  const name = "Repeated drawing name.pdf";
  const pdf = async (fixture) => ({
    name,
    mimeType: "application/pdf",
    buffer: await readFile(new URL(`../public/${fixture}.pdf`, import.meta.url)),
  });
  const file = page.locator("#file");
  await file.setInputFiles(await pdf("second"));
  await page
    .locator("#foot")
    .getByText(/^M-101/)
    .waitFor();

  await page.locator("[data-tool=count]").click();
  const point = await page.locator("#stage svg").evaluate((svg) => {
    const position = new DOMPoint(480, 350).matrixTransform(svg.getScreenCTM());
    return { x: position.x, y: position.y };
  });
  await page.mouse.click(point.x, point.y);
  await page.locator("#finish").click();
  await page.locator("#traceName").fill("Metric fixture");
  await page.locator("#confirm").click();
  const trace = page.locator("#rows [data-id]").filter({ hasText: "Metric fixture" });
  await trace.getByText("1 ea", { exact: true }).waitFor();

  const changed = await pdf("sample");
  for (const accept of [false, true]) {
    let message;
    page.once("dialog", async (dialog) => {
      message = dialog.message();
      if (accept) await dialog.accept();
      else await dialog.dismiss();
    });
    await file.setInputFiles(changed);
    await page.waitForFunction(() => !document.querySelector("#app").inert);
    assert.match(message ?? "", /Same name, different drawing.*without carrying over measurements/);
    assert.equal(await page.locator("#filename").innerText(), name);
    if (!accept) {
      await page
        .locator("#foot")
        .getByText(/^M-101/)
        .waitFor();
      await trace.getByText("1 ea", { exact: true }).waitFor();
    } else {
      await page
        .locator("#foot")
        .getByText(/^A-101/)
        .waitFor();
      assert.equal(await page.locator("#rows [data-id]").count(), 0);
      assert.equal(await page.locator("#sheet option").count(), 3);
    }
  }
}

async function quantities(estimate, expected) {
  for (const [name, value] of Object.entries(expected)) {
    await estimate
      .locator("tbody tr")
      .filter({ hasText: name })
      .getByText(value, { exact: true })
      .first()
      .waitFor();
  }
}

const baseline = {
  "Ready-mix concrete": "22.4 CY",
  "Floor finish": "1,267.2 SF",
  "Base trim": "134 LF",
  "Light fixtures": "12 EA",
};
const revised = { ...baseline, "Ready-mix concrete": "22.167 CY", "Floor finish": "1,254 SF" };

function independentReadback(csvPath, tradePath, boqPath) {
  const script = `
import csv
from math import isclose
import sys
import xml.etree.ElementTree as ET
import zipfile

expected = {
    "Ready-mix concrete": (22 + 1 / 6, "CY"),
    "Floor finish": (1254, "SF"),
    "Base trim": (134, "LF"),
    "Light fixtures": (12, "EA"),
}
headers = ["Item #", "Category", "Description", "Quantity", "Unit"]
with open(sys.argv[1], newline="", encoding="utf-8-sig") as file:
    reader = csv.DictReader(file)
    assert reader.fieldnames == headers + ["Notes"], reader.fieldnames
    approved = list(reader)
assert [row["Item #"] for row in approved] == ["1", "2"]
assert {row["Description"] for row in approved} == {"Base trim", "Light fixtures"}
for row in approved:
    quantity, unit = expected[row["Description"]]
    assert float(row["Quantity"]) == quantity
    assert row["Unit"] == unit and "A-101" in row["Notes"]

ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}

def check_book(path, trade):
    with zipfile.ZipFile(path) as archive:
        assert archive.testzip() is None
        manifest = ET.fromstring(archive.read("xl/workbook.xml"))
        names = [sheet.attrib["name"] for sheet in manifest.findall(".//s:sheet", ns)]
        assert names[:2] == ["Summary", "Takeoff"], names
        assert (len(names) > 2) == trade
        worksheet = ET.fromstring(archive.read("xl/worksheets/sheet2.xml"))

    cells = {cell.get("r"): cell for cell in worksheet.findall(".//s:c", ns)}

    def value(column, row):
        cell = cells[column + str(row)]
        if cell.get("t") == "inlineStr":
            return "".join(cell.find("s:is", ns).itertext())
        return cell.findtext("s:v", namespaces=ns)

    assert [value(col, 1) for col in "ABCDEFGH"] == headers + ["Unit Price", "Extended Cost", "Notes"]
    rows = {}
    for row in range(2, 6):
        name = value("C", row)
        assert name in expected and name not in rows, name
        assert value("A", row) == str(row - 1)
        assert value("B", row)
        quantity, unit = expected[name]
        assert cells[f"D{row}"].get("t") == "n"
        assert isclose(float(value("D", row)), quantity, rel_tol=1e-13)
        assert value("E", row) == unit
        assert "A-101" in value("H", row)
        assert len(cells[f"F{row}"]) == 0
        assert cells[f"G{row}"].findtext("s:f", namespaces=ns) == f'IF(F{row}="","",D{row}*F{row})'
        assert value("G", row) in (None, "")
        rows[name] = (value("A", row), value("D", row), unit)
    assert set(rows) == set(expected)
    assert cells["G6"].findtext("s:f", namespaces=ns) == "SUM(G2:G5)"
    return rows

assert check_book(sys.argv[2], True) == check_book(sys.argv[3], False)
print("Pass: CSV included only approved quantities; trade and BOQ workbooks reconciled all four lines")
`;
  const result = execFileSync("python", ["-I", "-B", "-c", script, csvPath, tradePath, boqPath], {
    encoding: "utf8",
  });
  console.log(result.trim());
}

try {
  const page = await openPage();
  let estimate = await show(page);
  await action(estimate, "example").click();
  await counts(estimate, "4", "0");
  assert.ok(await action(estimate, "final").isDisabled());
  for (const name of ["Ready-mix concrete", "Floor finish", "Base trim", "Light fixtures"]) {
    await pressApprove(estimate, name);
  }
  await counts(estimate, "4", "4");
  assert.ok(await action(estimate, "final").isEnabled());
  await quantities(estimate, baseline);
  console.log("Pass: approved four synthetic quantities");

  await hide(estimate);
  await page.locator("#rows [data-id]").first().click();
  const width = page.locator("#openingWidth");
  assert.equal(Number(await width.inputValue()), 8);
  await width.fill("10");
  let confirmationText;
  page.once("dialog", async (confirmation) => {
    confirmationText = confirmation.message();
    await confirmation.accept();
  });
  await page.locator("#applyEdit").click();
  await page.locator("#rows").getByText("1,140 ft²", { exact: true }).waitFor();
  assert.match(confirmationText ?? "", /Ready-mix concrete/);
  assert.match(confirmationText ?? "", /Floor finish/);
  estimate = await show(page);
  await counts(estimate, "4", "2");
  await quantities(estimate, revised);
  assert.ok(await action(estimate, "final").isDisabled());
  await hide(estimate);

  await page.locator("#undo").click();
  estimate = await show(page);
  await counts(estimate, "4", "2");
  await quantities(estimate, baseline);
  assert.ok(await action(estimate, "final").isDisabled());
  await hide(estimate);
  await page.locator("#redo").click();
  estimate = await show(page);
  await counts(estimate, "4", "2");
  await quantities(estimate, revised);
  assert.ok(await action(estimate, "final").isDisabled());
  console.log("Pass: widening the opening held two approvals and undo/redo kept both on hold");

  const csv = await clickDownload(page, action(estimate, "csv"));
  assert.match(csv.suggestedFilename(), /\.csv$/i);
  await pressApprove(estimate, "Ready-mix concrete");
  await pressApprove(estimate, "Floor finish");
  await counts(estimate, "4", "4");
  assert.ok(await action(estimate, "final").isEnabled());
  const layout = estimate.locator("#layout");
  assert.equal(await layout.inputValue(), "trade");
  const trade = await clickDownload(page, action(estimate, "final"));
  assert.equal(trade.suggestedFilename(), "Takeoff.xlsx");
  await layout.selectOption("boq");
  const boq = await clickDownload(page, action(estimate, "final"));
  assert.equal(boq.suggestedFilename(), "Takeoff.xlsx");
  independentReadback(await csv.path(), await trade.path(), await boq.path());
  await hide(estimate);

  const archive = await clickDownload(page, page.locator("#saveProject"));
  const name = archive.suggestedFilename();
  assert.match(name, /\.fieldscale$/i);
  const reopened = await openPage();
  await reopened.locator("#file").setInputFiles({
    name,
    mimeType: "application/octet-stream",
    buffer: await readFile(await archive.path()),
  });
  await reopened.locator("#rows").getByText("1,140 ft²", { exact: true }).waitFor();
  estimate = await show(reopened);
  await counts(estimate, "4", "4");
  assert.ok(await action(estimate, "final").isEnabled());
  await quantities(estimate, revised);
  console.log("Pass: a fresh page reopened the project archive with all four revised quantities approved");
  await checkSameNameImport(await openPage());
  assert.deepEqual(errors, []);
  console.log(
    "Pass: cancel preserved the current drawing and measurement; accepting opened changed bytes separately",
  );
} finally {
  await browser.close();
}
