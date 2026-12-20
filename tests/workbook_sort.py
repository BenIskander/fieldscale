"""Simulate an Excel-style Takeoff sort offline. No Excel calculation engine is used."""
import io
from pathlib import Path
import re
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / ".verify" / "pydeps"))
sys.path.insert(0, str(ROOT / "tests"))

from openpyxl import load_workbook
from openpyxl.formula.translate import Translator
from workbook_contract import export, fixture


def sorted_copy(book, end):
    """Move complete detail rows and translate row-relative formulas as a sort does."""
    ws = book["Takeoff"]
    snapshots = [
        [(cell.coordinate, cell.value, cell.data_type) for cell in ws[row][:8]]
        for row in range(2, end + 1)
    ]
    snapshots.sort(key=lambda cells: (-cells[3][1], -cells[0][1]))
    for row, cells in enumerate(snapshots, 2):
        for col, (origin, value, kind) in enumerate(cells, 1):
            destination = ws.cell(row, col)
            if kind == "f":
                value = Translator(value, origin=origin).translate_formula(destination.coordinate)
            destination.value = value
            if kind == "s":
                destination.data_type = "s"
    stream = io.BytesIO()
    book.save(stream)
    return load_workbook(io.BytesIO(stream.getvalue()))


class SortContract(unittest.TestCase):
    def test_sorted_takeoff_and_linked_views(self):
        for layout in ("trade", "boq"):
            with self.subTest(layout=layout):
                data = fixture(layout)
                # Names collide with reserved tabs and with each other after sanitizing.
                for category in ("Summary", "Takeoff", "History"):
                    item = dict(data["items"][0], id=len(data["items"]) + 1,
                                trade=category, division=category,
                                description="Fictional " + category)
                    data["items"].append(item)
                result = export(data)
                self.assertEqual(result.returncode, 0, result.stderr.decode(errors="replace"))
                book = load_workbook(io.BytesIO(result.stdout))
                end = len(data["items"]) + 1
                old_ids = [book["Takeoff"].cell(r, 1).value for r in range(2, end + 1)]
                book = sorted_copy(book, end)
                master = book["Takeoff"]
                new_ids = [master.cell(r, 1).value for r in range(2, end + 1)]
                self.assertNotEqual(old_ids, new_ids)
                self.assertEqual(set(new_ids), {x["id"] for x in data["items"]})
                by_id = {x["id"]: x for x in data["items"]}
                row_by_id = {master.cell(r, 1).value: r for r in range(2, end + 1)}
                key = "trade" if layout == "trade" else "division"
                for item_id, row in row_by_id.items():
                    item = by_id[item_id]
                    for col, field in ((2, key), (3, "description"), (4, "quantity"), (5, "unit")):
                        self.assertEqual(master.cell(row, col).value, item[field])
                    self.assertIsNone(master.cell(row, 6).value)
                    self.assertEqual(master.cell(row, 7).value, f'=IF(F{row}="","",D{row}*F{row})')
                    notes = master.cell(row, 8).value
                    for field in ("section", "detail", "sheet", "revision", "source", "measurement", "notes"):
                        if item[field]:
                            self.assertIn(item[field], notes)
                self.assertEqual(master.auto_filter.ref, f"A1:H{end}")
                self.assertEqual(master[f"G{end + 1}"].value, f"=SUM(G2:G{end})")
                self.assertEqual(master[f"A{end + 1}"].hyperlink.location, "'Summary'!A1")
                summary = book["Summary"]
                self.assertEqual(summary["B3"].hyperlink.location, "'Takeoff'!A1")
                if layout == "boq":
                    self.assertEqual(set(book.sheetnames), {"Summary", "Takeoff"})
                    continue
                tabs = set(book.sheetnames) - {"Summary", "Takeoff"}
                self.assertEqual(len(tabs), len({x["trade"] for x in data["items"]}))
                self.assertEqual(len({name.casefold() for name in book.sheetnames}), len(book.sheetnames))
                seen = set()
                for r in range(6, 6 + len(tabs)):
                    category = summary.cell(r, 2).value
                    location = summary.cell(r, 2).hyperlink.location
                    match = re.fullmatch(r"'((?:[^']|'')+)'!A1", location)
                    self.assertIsNotNone(match)
                    tab = match.group(1).replace("''", "'")
                    self.assertIn(tab, tabs)
                    ws = book[tab]
                    self.assertEqual(ws["A1"].value, category)
                    self.assertEqual(ws["A2"].hyperlink.location, "'Summary'!A1")
                    for row in range(4, ws.max_row + 1):
                        item_id = ws.cell(row, 1).value
                        self.assertNotIn(item_id, seen)
                        seen.add(item_id)
                        item = by_id[item_id]
                        self.assertEqual(item["trade"], category)
                        self.assertEqual(ws.cell(row, 2).value, item["section"] or "Not listed")
                        self.assertEqual(ws.cell(row, 4).value, item["detail"] or "Not listed")
                        self.assertEqual(ws.cell(row, 7).value, item["source"] or "Not listed")
                        for target, source, field in (("C", "C", "description"), ("E", "D", "quantity"), ("F", "E", "unit")):
                            formula = ws[f"{target}{row}"].value
                            ids = f"Takeoff!$A$2:$A${end}"
                            values = f"Takeoff!${source}$2:${source}${end}"
                            expected = f'=IF(COUNTIF({ids},$A{row})<>1,"CHECK ID",INDEX({values},MATCH($A{row},{ids},0)))'
                            self.assertEqual(formula, expected)
                            # Resolve the asserted lookup by ID in the sorted master.
                            self.assertEqual(master[f"{source}{row_by_id[item_id]}"].value, item[field])
                self.assertEqual(seen, set(by_id))


if __name__ == "__main__":
    unittest.main(verbosity=2)
