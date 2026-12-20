import { mkdir, writeFile } from "node:fs/promises";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

// Physical sheet size is 24 × 36 inches. Drawing coordinates below are
// 100 pixels/inch, converted to PDF points without rasterizing the artwork.
const unit = 72 / 100;
const W = 2400,
  H = 3600;
const pdf = await PDFDocument.create();
pdf.setTitle("Cedar Annex | Electrical layout");
pdf.setAuthor("Cedar Drafting Studio");
pdf.setCreationDate(new Date("2025-02-12T12:00:00Z"));
pdf.setModificationDate(new Date("2025-02-12T12:00:00Z"));
const font = await pdf.embedFont(StandardFonts.Helvetica);
const ink = rgb(0.06, 0.08, 0.1);
const annotations = [];
const artwork = [
  [0, 0, 24, 3],
  [0, 0, 3, 24],
  [0, 21, 15, 3],
  [21, 0, 3, 13],
  [8, 7, 3, 11],
  [8, 12, 11, 3],
  [15, 6, 3, 4],
  [18, 18, 6, 3],
];
function turn(x, y, w, h, angle) {
  if (angle === 90) return [24 - y - h, x, h, w];
  if (angle === 180) return [24 - x - w, 24 - y - h, w, h];
  if (angle === 270) return [y, 24 - x - w, h, w];
  return [x, y, w, h];
}
function sheet() {
  const page = pdf.addPage([W * unit, H * unit]);
  const n = pdf.getPageCount();
  const rect = (x, y, w, h, color = ink) =>
    page.drawRectangle({
      x: x * unit,
      y: (H - y - h) * unit,
      width: w * unit,
      height: h * unit,
      color,
    });
  const line = (x, y, X, Y) =>
    page.drawLine({
      start: { x: x * unit, y: (H - y) * unit },
      end: { x: X * unit, y: (H - Y) * unit },
      thickness: 0.7 * unit,
      color: ink,
    });
  const text = (s, x, y, size = 22) =>
    page.drawText(s, {
      x: x * unit,
      y: (H - y) * unit,
      size: size * unit,
      font,
      color: ink,
    });
  const device = (x, y, angle = 0, role = "installed") => {
    const parts = role === "distractor" ? [...artwork.slice(0, 6), [15, 16, 3, 5], [18, 18, 6, 3]] : artwork;
    for (const [a, b, w, h] of parts) {
      const [u, v, U, V] = turn(a, b, w, h, angle);
      rect(x - 12 + u, y - 12 + v, U, V);
    }
    annotations.push({
      page: n,
      role,
      angle,
      centerPx: [x, y],
      box: { x: (x - 18) * unit, y: (y - 18) * unit, width: 36 * unit, height: 36 * unit },
    });
  };
  return { rect, line, text, device };
}
{
  const s = sheet();
  s.text("CEDAR ANNEX / ELECTRICAL LAYOUT", 110, 100, 34);
  s.line(110, 120, 2260, 120);
  s.device(360, 360);
  s.device(1200, 760);
  s.device(1290, 760, 90);
  s.device(1245, 760, 0, "distractor");
  s.device(780, 1200, 180);
  s.device(1200, 2400, 270);
  s.device(1800, 900, 90);
  s.device(1850, 900, 0, "distractor");
  s.line(1820, 210, 2250, 210);
  s.text("DEVICE KEY", 1820, 245);
  s.device(1850, 300, 0, "legend");
  s.text("Control point", 1890, 307);
  s.line(1820, 345, 2250, 345);
  s.text("E-101", 2150, 3480, 32);
}
{
  const s = sheet();
  s.text("CEDAR ANNEX / LEVEL TWO", 110, 100, 34);
  s.line(110, 120, 2260, 120);
  s.device(420, 480, 180);
  s.device(900, 1800, 270);
  s.device(1200, 1200, 90);
  s.device(1245, 1200, 90, "distractor");
  s.text("EQUIPMENT SCHEDULE", 1800, 230);
  s.line(1800, 250, 2260, 250);
  s.device(1830, 300, 0, "schedule");
  s.text("Control point", 1870, 308);
  s.line(1800, 345, 2260, 345);
  s.text("E-102", 2150, 3480, 32);
}
sheet(); // Deliberately blank.
const expected = [1, 2, 3].map((page) => ({
  page,
  installed: annotations.filter((a) => a.page === page && a.role === "installed").length,
  matching: annotations.filter((a) => a.page === page && a.role !== "distractor").length,
}));
await mkdir(new URL("../.verify/", import.meta.url), { recursive: true });
await writeFile(new URL("../.verify/symbols.pdf", import.meta.url), await pdf.save());
await writeFile(
  new URL("../.verify/symbols.json", import.meta.url),
  JSON.stringify(
    {
      pixelsPerInch: 100,
      pagePoints: [W * unit, H * unit],
      reference: annotations[0].box,
      expected,
      annotations,
    },
    null,
    2,
  ) + "\n",
);
