"""Independent OOXML contract checks for the offline quantity workbook."""

import io
import json
from pathlib import Path
import re
import subprocess
import sys
import unittest
import xml.etree.ElementTree as ET
import zipfile


NS = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
EXPORTER = Path(__file__).resolve().parents[1] / "tools" / "workbook.py"
TAKEOFF_HEADERS = "Item #|Category|Description|Quantity|Unit|Unit Price|Extended Cost|Notes"
TRADE_HEADERS = "Item #|Section|Item Description|Detail/Keynote #|Quantity|Unit|Source row"


def fixture(layout):
    fields = (
        ("Deck/Stud's*", "03 Concrete*", "Footings", "=HYPERLINK(\"file:///example\")",
         22.456789012345, "CY", "001", "A001", "01", "P001", "MT1", "base"),
        ("Deck/Stud's*", "03 Concrete*", "Slabs", "+Patch at court",
         4.5, "SF", "", "A002", "02", "P002", "MT2", "alternate"),
        ("Deck?Stud's*", "03 ConcreteB", "North", "+Patch at court",
         12, "EA", "003 / 009", "A003", "03", "P003", "MT3", "base"),
        ("Deck/Stud's*", "03 Concrete*", "Slabs", "@Edge strip",
         18, "LF", "007", "A004", "04", "P004", "MT4", "base"),
    )
    keys = "trade division section description quantity unit detail sheet revision source measurement scope".split()
    return {
        "layout": layout,
        "project": "Fictional Lake School",
        "package": "Annex",
        "revision": "R17",
        "issueDate": "2026-09-18",
        "items": [
            dict(zip(keys, values), id=index, notes="-Measure from grid ☃")
            for index, values in enumerate(fields, 1)
        ],
    }


def export(payload):
    return subprocess.run(
        [sys.executable, "-I", "-B", str(EXPORTER)],
        input=json.dumps(payload, ensure_ascii=False).encode(),
        capture_output=True,
        timeout=30,
    )


class Workbook:
    def __init__(self, data):
        with zipfile.ZipFile(io.BytesIO(data)) as workbook:
            self.members = workbook.namelist()
            if workbook.testzip():
                raise ValueError("Invalid ZIP data")
            self.xml = {
                name: ET.fromstring(workbook.read(name))
                for name in self.members if name.endswith((".xml", ".rels"))
            }
        self.book = self.xml["xl/workbook.xml"]
        relations = {
            relation.get("Id"): relation.get("Target")
            for relation in self.xml["xl/_rels/workbook.xml.rels"]
        }
        self.sheets = {}
        for sheet in self.book.findall("s:sheets/s:sheet", NS):
            target = relations[sheet.get(REL + "id")]
            path = target.lstrip("/") if target.startswith("/") else "xl/" + target
            self.sheets[sheet.get("name")] = self.xml[path]
        self.styles = self.xml["xl/styles.xml"]
        self.shared = [
            "".join(node.itertext()) for node in self.xml.get("xl/sharedStrings.xml", ())
        ]

    def cells(self, sheet):
        return {cell.get("r"): cell for cell in self.sheets[sheet].findall(".//s:c", NS)}

    def value(self, cell):
        kind = cell.get("t", "n")
        if kind == "inlineStr":
            return "".join(cell.find("s:is", NS).itertext())
        value = cell.findtext("s:v", namespaces=NS)
        if kind == "s":
            return self.shared[int(value)]
        if kind == "n" and value:
            return float(value)
        return value

    def format(self, cell):
        style = self.styles.find("s:cellXfs", NS)[int(cell.get("s", 0))]
        num_fmt = style.get("numFmtId")
        custom = {
            fmt.get("numFmtId"): fmt.get("formatCode")
            for fmt in self.styles.findall("s:numFmts/s:numFmt", NS)
        }
        return style, custom.get(num_fmt)

    def destinations(self, sheet):
        links = [
            node.get("location", "").lstrip("#")
            for node in self.sheets[sheet].findall("s:hyperlinks/s:hyperlink", NS)
        ]
        links.extend(
            match.group(1)
            for cell in self.cells(sheet).values()
            for match in re.finditer(r'HYPERLINK\("#([^"]+)"', self.formula(cell) or "", re.I)
        )
        return {
            link.rsplit("!", 1)[0].strip("'").replace("''", "'")
            for link in links if "!" in link
        }

    @staticmethod
    def formula(cell):
        return cell.findtext("s:f", namespaces=NS)


class Contract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not EXPORTER.is_file():
            raise FileNotFoundError(EXPORTER)

    def build(self, payload):
        result = export(payload)
        self.assertEqual(result.returncode, 0, result.stderr.decode(errors="replace"))
        book = Workbook(result.stdout)
        for name in book.members:
            self.assertFalse(re.search(r"externalLinks|vbaProject", name, re.I), name)
        for part in book.xml.values():
            self.assertFalse(any(node.get("TargetMode") == "External" for node in part))
        for tab in book.book.findall("s:sheets/s:sheet", NS):
            self.assertEqual(tab.get("state", "visible"), "visible")
        mode = book.book.find("s:calcPr", NS)
        self.assertEqual(mode.get("calcMode", "auto"), "auto")
        self.assertEqual(mode.get("fullCalcOnLoad"), "1")
        for name in book.sheets:
            for cell in book.cells(name).values():
                if book.formula(cell) is not None:
                    self.assertIn(cell.findtext("s:v", namespaces=NS), (None, ""))
        return book

    def header(self, book, sheet, row, expected):
        cells = book.cells(sheet)
        actual = [book.value(cells[f"{col}{row}"]) for col in "ABCDEFGH"[:len(expected.split("|"))]]
        self.assertEqual("|".join(actual), expected)

    def check_takeoff(self, book, payload):
        self.header(book, "Takeoff", 1, TAKEOFF_HEADERS)
        cells = book.cells("Takeoff")
        count = len(payload["items"])
        end = count + 1
        self.assertEqual(set(address for address in cells if re.fullmatch(r"A[2-9]|A\d{2,}", address)
                             and isinstance(book.value(cells[address]), float)),
                         {f"A{row}" for row in range(2, end + 1)})
        actual = {}
        for row in range(2, end + 1):
            item_id = book.value(cells[f"A{row}"])
            self.assertIsInstance(item_id, float)
            item = next(item for item in payload["items"] if item["id"] == item_id)
            category = item["trade" if payload["layout"] == "trade" else "division"]
            self.assertEqual(book.value(cells[f"B{row}"]), category)
            self.assertEqual(book.value(cells[f"C{row}"]), item["description"])
            self.assertIsNone(book.formula(cells[f"C{row}"]))
            self.assertEqual(book.value(cells[f"D{row}"]), item["quantity"])
            self.assertEqual(book.format(cells[f"D{row}"])[1], "#,##0.##")
            self.assertEqual(book.value(cells[f"E{row}"]), item["unit"])
            money_input, extension = cells[f"F{row}"], cells[f"G{row}"]
            self.assertEqual(len(money_input), 0)
            self.assertIn(money_input.get("t", "n"), ("n", ""))
            style, num_fmt = book.format(money_input)
            self.assertEqual(num_fmt, "$#,##0.00")
            fill = book.styles.find("s:fills", NS)[int(style.get("fillId"))]
            rgb = fill.find("s:patternFill/s:fgColor", NS).get("rgb")[-6:]
            red, green, blue = (int(rgb[i:i + 2], 16) for i in (0, 2, 4))
            self.assertTrue(red >= 240 and green >= 230 and 125 <= blue < green, rgb)
            self.assertEqual(book.format(extension)[1], "$#,##0.00")
            self.assertEqual(book.formula(extension), f'IF(F{row}="","",D{row}*F{row})')
            notes = book.value(cells[f"H{row}"])
            self.assertIsNone(book.formula(cells[f"H{row}"]))
            self.assertIn(item["notes"], notes)
            for ref in (item["detail"] or "Not listed", item["sheet"], item["revision"]):
                self.assertIn(ref, notes)
            if payload["layout"] == "boq":
                self.assertIn(item["section"], notes)
            self.assertEqual(book.format(cells[f"H{row}"])[0].find("s:alignment", NS).get("wrapText"), "1")
            actual[item_id] = (book.value(cells[f"D{row}"]), book.value(cells[f"E{row}"]))
        self.assertEqual(set(actual), set(range(1, count + 1)))
        self.assertEqual(book.formula(cells[f"G{end + 1}"]), f"SUM(G2:G{end})")
        takeoff = book.sheets["Takeoff"]
        self.assertEqual(takeoff.find("s:autoFilter", NS).get("ref"), f"A1:H{end}")
        pane = takeoff.find("s:sheetViews/s:sheetView/s:pane", NS)
        self.assertEqual(pane.get("ySplit"), "1")
        cf = takeoff.findall("s:conditionalFormatting", NS)
        self.assertTrue(any(f"G{end + 1}" in rule.get("sqref") for rule in cf))
        return actual

    def check_summary(self, book, payload):
        cells = book.cells("Summary")
        category_key = "trade" if payload["layout"] == "trade" else "division"
        categories = {item[category_key] for item in payload["items"]}
        end = len(payload["items"]) + 1
        found = set()
        for row in range(6, 6 + len(categories)):
            category = book.value(cells[f"B{row}"])
            found.add(category)
            formulas = [book.formula(cell) for address, cell in cells.items()
                        if re.fullmatch(rf"[A-Z]+{row}", address) and book.formula(cell)]
            matching = [f for f in formulas if re.match(r"SUMIF\(", f, re.I)]
            self.assertEqual(len(matching), 1)
            formula = matching[0].replace("'Takeoff'", "Takeoff")
            self.assertTrue(formula.startswith(f"SUMIF(Takeoff!$B$2:$B${end},"))
            self.assertTrue(formula.endswith(f",Takeoff!$G$2:$G${end})"))
            self.assertRegex(formula, rf"\$?B\$?{row}\b")
            if any(character in category for character in "*?~"):
                self.assertIn("SUBSTITUTE(", formula)
        self.assertEqual(found, categories)

    def check_trade(self, book, payload):
        self.assertEqual(next(iter(book.sheets)), "Summary")
        detail_tabs = set(book.sheets) - {"Takeoff", "Summary"}
        self.assertEqual(len(detail_tabs), len({item["trade"] for item in payload["items"]}))
        self.assertEqual(len({name.casefold() for name in book.sheets}), len(book.sheets))
        self.assertEqual(book.destinations("Summary") & set(book.sheets), detail_tabs | {"Takeoff"})
        summary_values = " ".join(str(book.value(cell)) for cell in book.cells("Summary").values())
        for field in ("project", "package", "revision"):
            self.assertIn(payload[field], summary_values)
        self.assertIn("Summary", book.destinations("Takeoff"))
        items = {item["id"]: item for item in payload["items"]}
        seen = set()
        for name in detail_tabs:
            self.assertLessEqual(len(name), 31)
            self.assertIsNone(re.search(r"[\\/:?*\[\]]", name))
            self.assertIn("Summary", book.destinations(name))
            self.header(book, name, 3, TRADE_HEADERS)
            cells = book.cells(name)
            rows = sorted(int(addr[1:]) for addr, cell in cells.items()
                          if re.fullmatch(r"A\d+", addr) and isinstance(book.value(cell), float))
            self.assertTrue(rows)
            sheet = book.sheets[name]
            self.assertEqual(sheet.find("s:autoFilter", NS).get("ref"), f"A3:G{rows[-1]}")
            self.assertEqual(sheet.find("s:sheetViews/s:sheetView/s:pane", NS).get("ySplit"), "3")
            for row in rows:
                item_id = book.value(cells[f"A{row}"])
                self.assertNotIn(item_id, seen)
                seen.add(item_id)
                item = items[item_id]
                self.assertEqual(book.value(cells[f"B{row}"]), item["section"])
                self.assertEqual(book.value(cells[f"D{row}"]), item["detail"] or "Not listed")
                for column in "CEF":
                    lookup = book.formula(cells[f"{column}{row}"])
                    self.assertIsNotNone(lookup)
                    self.assertRegex(lookup, r"(?i)MATCH\(|VLOOKUP\(")
                    self.assertRegex(lookup, rf"\$?A\$?{row}\b")
                    self.assertIn("Takeoff", lookup)
        self.assertEqual(seen, set(items))

    def test_layouts(self):
        quantities = {}
        for layout in ("trade", "boq"):
            with self.subTest(layout=layout):
                payload = fixture(layout)
                book = self.build(payload)
                quantities[layout] = self.check_takeoff(book, payload)
                self.check_summary(book, payload)
                if layout == "trade":
                    self.check_trade(book, payload)
                else:
                    self.assertEqual(set(book.sheets), {"Takeoff", "Summary"})
        if len(quantities) == 2:
            self.assertEqual(quantities["trade"], quantities["boq"])

    def test_single_item(self):
        for layout in ("trade", "boq"):
            with self.subTest(layout=layout):
                payload = fixture(layout)
                payload["items"] = payload["items"][:1]
                book = self.build(payload)
                self.check_takeoff(book, payload)
                if layout == "trade":
                    self.check_trade(book, payload)
                else:
                    self.assertIn(set(book.sheets), ({"Takeoff"}, {"Takeoff", "Summary"}))

    def test_rejects_incomplete_input_without_a_workbook(self):
        for case in ("empty", "duplicate", "missing division"):
            with self.subTest(case=case):
                payload = fixture("boq")
                if case == "empty":
                    payload["items"].clear()
                elif case == "duplicate":
                    payload["items"][1]["id"] = 1
                else:
                    payload["items"][0]["division"] = ""
                result = export(payload)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(result.stdout, b"")


if __name__ == "__main__":
    unittest.main(verbosity=2)
