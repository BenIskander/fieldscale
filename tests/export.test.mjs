import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { csv, workbook } from "../src/export.ts";

test("CSV safety round trip through independent standard-library readers", () => {
  const rows = [
    ["Name", "Quantity", "Notes"],
    ['Hall, east "A"', 12.5, "μm · ft²\nsecond line"],
    ['=HYPERLINK("https://example.invalid")', -4, "  +SUM(1,2)"],
    ["@cmd", 0, "\t=1+1"],
    ["_x0041_ & < >", 1e-7, " space\rreturn "],
    Array.from({ length: 28 }, (_, i) => i),
  ];
  const script = String.raw`
import base64, csv, io, json, sys, zipfile, xml.etree.ElementTree as ET
data = json.load(sys.stdin)
rows = list(csv.reader(io.StringIO(data['csv'], newline='')))
assert rows[1] == ['Hall, east "A"', '12.5', 'μm · ft²\nsecond line'], rows
assert rows[2][0].startswith("'=") and rows[2][1] == '-4' and rows[2][2].startswith("'  +")
assert rows[3] == ["'@cmd", '0', "'\t=1+1"]
`;
  const result = spawnSync(process.env.PYTHON ?? "python", ["-c", script], {
    input: JSON.stringify({ csv: csv(rows) }),
    encoding: "utf8",
    env: { ...process.env, PYTHONUTF8: "1" },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test("rejects nonfinite numbers and oversized Excel cells", async () => {
  assert.throws(() => csv([[Infinity]]), /finite/);
  await assert.rejects(() => workbook([[NaN]]), /finite/);
  await assert.rejects(() => workbook([["a".repeat(32768)]]), /32767/);
});
