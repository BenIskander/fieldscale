import { PDFDocument, StandardFonts, rgb, degrees } from "pdf-lib";
import { writeFile } from "node:fs/promises";

const ink = rgb(0.13, 0.17, 0.2),
  faint = rgb(0.4, 0.45, 0.48),
  pale = rgb(0.91, 0.93, 0.93);
async function document() {
  const doc = await PDFDocument.create();
  doc.setTitle("Willow Creek Community Hall");
  doc.setAuthor("Northbank Studio");
  doc.setCreationDate(new Date("2025-02-12T12:00:00Z"));
  doc.setModificationDate(new Date("2025-02-12T12:00:00Z"));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  function sheet() {
    const p = doc.addPage([1440, 1000]);
    const line = (x, y, X, Y, w = 0.8, c = ink) =>
      p.drawLine({ start: { x, y: 1000 - y }, end: { x: X, y: 1000 - Y }, thickness: w, color: c });
    const box = (x, y, w, h, t = 1, c = ink, fill) =>
      p.drawRectangle({
        x,
        y: 1000 - y - h,
        width: w,
        height: h,
        borderWidth: t,
        borderColor: c,
        color: fill,
      });
    const txt = (s, x, y, size = 12, b = false, c = ink, rot = 0) =>
      p.drawText(s, { x, y: 1000 - y, size, font: b ? bold : font, color: c, rotate: degrees(rot) });
    const circ = (x, y, r, t = 1, c = ink) =>
      p.drawCircle({ x, y: 1000 - y, size: r, borderWidth: t, borderColor: c });
    const symbol = (x, y) => {
      circ(x, y, 15, 1.4);
      line(x - 10, y, x + 10, y, 1.2);
      line(x, y - 10, x, y + 10, 1.2);
    };
    return { p, line, box, txt, circ, symbol };
  }
  return { doc, sheet };
}
function dimension(a, x, y, X, Y, label) {
  const { line, txt } = a;
  line(x, y, X, Y, 0.75, faint);
  for (const [u, v] of [
    [x, y],
    [X, Y],
  ])
    line(u - 4, v + 4, u + 4, v - 4, 1.1);
  if (y === Y) txt(label, (x + X) / 2 + 35, y - 7, 13, true);
  else txt(label, x - 8, (y + Y) / 2 + 20, 13, true, ink, 90);
}
function frame(a, number, name, scale) {
  const { line, box, txt } = a;
  box(24, 24, 1392, 952, 1.1);
  line(24, 910, 1416, 910, 1.2);
  line(900, 910, 900, 976);
  line(1210, 910, 1210, 976);
  txt("NORTHBANK STUDIO", 42, 938, 17, true);
  txt("WILLOW CREEK  /  COMMUNITY HALL", 42, 958, 12);
  txt(name, 920, 938, 16, true);
  txt("ISSUED FOR REVIEW  /  12 FEB 2025", 920, 958, 10);
  txt(number, 1230, 941, 24, true);
  txt(scale, 1230, 962, 11);
}
const main = await document();
{
  const a = main.sheet(),
    { line, box, txt, circ, symbol } = a;
  frame(a, "A-101", "GROUND FLOOR PLAN", "1/3 in = 1 ft");
  txt("Willow Creek \u2022 Community Hall", 52, 58, 23, true);
  txt("Architectural plan  /  Ground level", 52, 80, 13);
  line(52, 92, 1386, 92, 1);
  // Exterior slab perimeter and inset wall faces. Door openings are cut into both faces.
  line(180, 140, 1140, 140, 2);
  line(180, 140, 180, 860, 2);
  line(1140, 140, 1140, 860, 2);
  line(190, 150, 1130, 150, 1.2);
  line(190, 150, 190, 850, 1.2);
  line(1130, 150, 1130, 850, 1.2);
  const doors = [420, 828],
    width = 72;
  let start = 180;
  for (const x of doors) {
    line(start, 860, x, 860, 2);
    line(start === 180 ? 190 : start, 850, x, 850, 1.2);
    line(x, 850, x, 860, 1.5);
    line(x + width, 850, x + width, 860, 1.5);
    // Open leaf and quarter-circle swing, kept inside the plan.
    line(x, 850, x, 778, 1.5);
    let px = x,
      py = 778;
    for (let i = 1; i <= 24; i++) {
      let t = -Math.PI / 2 + (i * Math.PI) / 48;
      let nx = x + width * Math.cos(t),
        ny = 850 + width * Math.sin(t);
      line(px, py, nx, ny, 0.8);
      px = nx;
      py = ny;
    }
    start = x + width;
  }
  line(start, 860, 1140, 860, 2);
  line(start, 850, 1130, 850, 1.2);
  box(564, 428, 192, 144, 1.8);
  box(570, 434, 180, 132, 0.7);
  txt("FLOOR OPENING", 611, 501, 12, true);
  txt("8 ft x 6 ft", 627, 519, 11);
  for (const y of [260, 380, 740]) for (const x of [300, 540, 780, 1020]) symbol(x, y);
  txt("MULTIPURPOSE HALL", 260, 550, 16, true);
  txt("FIN. FLOOR  0 ft - 0 in", 260, 570, 11, false, faint);
  // Window bands along the north wall.
  for (const x of [264, 504, 744, 984]) {
    box(x, 140, 72, 10, 1, ink, rgb(1, 1, 1));
    line(x, 145, x + 72, 145, 0.65);
    line(x + 3, 140, x + 3, 150);
    line(x + 69, 140, x + 69, 150);
  }
  dimension(a, 180, 112, 1140, 112, "40\x27 - 0\x22");
  line(180, 118, 180, 136, 0.7, faint);
  line(1140, 118, 1140, 136, 0.7, faint);
  dimension(a, 137, 140, 137, 860, "30\x27 - 0\x22");
  line(142, 140, 176, 140, 0.7, faint);
  line(142, 860, 176, 860, 0.7, faint);
  for (let i = 0; i < 5; i++) {
    let x = 180 + i * 240;
    circ(x, 103, 8, 0.8);
    txt(String(i + 1), x - 3, 107, 9, true);
  }
  for (let i = 0; i < 4; i++) {
    let y = 140 + i * 240;
    circ(105, y, 10, 0.8);
    txt(String.fromCharCode(65 + i), 102, y + 3, 9, true);
  }
  line(1170, 140, 1170, 860, 0.8, faint);
  txt("SYMBOL KEY", 1190, 170, 15, true);
  line(1190, 181, 1390, 181, 0.8);
  symbol(1210, 213);
  txt("Ceiling light", 1235, 217, 12);
  circ(1210, 264, 15, 1.4);
  line(1200, 264, 1220, 264, 1.2);
  line(1210, 254, 1210, 274, 1.2);
  txt("Light type L1", 1235, 268, 12);
  txt("PLAN NOTES", 1190, 324, 15, true);
  line(1190, 335, 1390, 335, 0.8);
  txt("01  Dimensions to slab edge.", 1190, 358, 11);
  txt("02  Verify field conditions.", 1190, 379, 11);
  txt("03  Opening shown centered.", 1190, 400, 11);
  txt("GRAPHIC SCALE", 1190, 494, 14, true);
  for (let i = 0; i < 4; i++) {
    box(1190 + i * 48, 511, 48, 10, 0.8, ink, i % 2 ? pale : ink);
    txt(String(2 * i), 1188 + 48 * i, 539, 11);
  }
  txt("8 ft", 1376, 539, 11);
  txt("N", 1285, 775, 15, true);
  line(1290, 785, 1290, 833, 1.5);
  line(1290, 785, 1282, 804, 1.5);
  line(1290, 785, 1298, 804, 1.5);
}
{
  const a = main.sheet();
  frame(a, "A-102", "ROTATED PLAN", "1/3 in = 1 ft");
  a.txt("WILLOW CREEK / ROTATED PLAN", 60, 70, 20, true);
  a.box(220, 160, 960, 720, 2);
  a.box(230, 170, 940, 700, 1);
  dimension(a, 220, 130, 1180, 130, "40\x27 - 0\x22");
  a.p.setCropBox(40, 60, 1360, 880);
  a.p.setRotation(degrees(90));
}
{
  const a = main.sheet();
  frame(a, "A-501", "DETAIL STUDIES", "AS NOTED");
  a.txt("WILLOW CREEK / DETAIL STUDIES", 60, 70, 20, true);
  a.box(140, 220, 480, 320, 1.8);
  dimension(a, 140, 192, 620, 192, "20 ft");
  a.txt("01  ROOM STUDY  /  24 pt per ft", 140, 575, 15, true);
  a.box(840, 260, 360, 240, 1.8);
  dimension(a, 840, 232, 1200, 232, "30 ft");
  a.txt("02  HALL STUDY  /  12 pt per ft", 840, 535, 15, true);
}
const metric = await document();
{
  const a = metric.sheet();
  frame(a, "M-101", "METRIC PLAN", "60 pt = 1 m");
  a.txt("WILLOW CREEK / METRIC STUDY", 60, 70, 20, true);
  a.box(300, 230, 360, 240, 2);
  a.box(309, 239, 342, 222, 1);
  dimension(a, 300, 200, 660, 200, "6 m");
  dimension(a, 265, 230, 265, 470, "4 m");
  a.txt("ROOM EXTENTS  /  6 m x 4 m", 300, 510, 14, true);
}
for (const [name, doc] of [
  ["sample", main.doc],
  ["second", metric.doc],
])
  await writeFile(new URL("../public/" + name + ".pdf", import.meta.url), await doc.save());
