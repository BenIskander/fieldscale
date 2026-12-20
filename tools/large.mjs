import { mkdir, writeFile } from "node:fs/promises";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { chromium } from "playwright";

const pdf = await PDFDocument.create();
pdf.setTitle("Cedar Annex - Full drawing issue");
pdf.setAuthor("Cedar Drafting Studio");
pdf.setCreationDate(new Date("2025-02-12T12:00:00Z"));
pdf.setModificationDate(new Date("2025-02-12T12:00:00Z"));
const font = await pdf.embedFont(StandardFonts.Helvetica);
const black = rgb(0.06, 0.08, 0.1);
const graphite = rgb(0.32, 0.36, 0.38);
const unit = 72 / 150;
const reference = { x: 120, y: 110.4, width: 17.28, height: 17.28 };

// The same drawing commands drive the vector sheets and the image-only scan.
function vector(page, height) {
  return {
    line(x, y, X, Y, weight = 0.8, light = false) {
      page.drawLine({
        start: { x, y: height - y },
        end: { x: X, y: height - Y },
        thickness: weight,
        color: light ? graphite : black,
      });
    },
    rect(x, y, w, h) {
      page.drawRectangle({ x, y: height - y - h, width: w, height: h, color: black });
    },
    text(s, x, y, size = 12) {
      page.drawText(s, { x, y: height - y, size, font, color: black });
    },
  };
}
function draw(g, width, height, number, dense) {
  const line = (...args) => g.line(...args);
  const text = (...args) => g.text(...args);
  const parts = [
    [0, 0, 24, 3],
    [0, 0, 3, 24],
    [0, 21, 15, 3],
    [21, 0, 3, 13],
    [8, 7, 3, 11],
    [8, 12, 11, 3],
    [15, 6, 3, 4],
    [18, 18, 6, 3],
  ];
  function device(x, y) {
    for (const [a, b, w, h] of parts) g.rect(x + (a - 12) * unit, y + (b - 12) * unit, w * unit, h * unit);
  }
  line(36, 36, width - 36, 36, 1.3);
  line(width - 36, 36, width - 36, height - 36, 1.3);
  line(width - 36, height - 36, 36, height - 36, 1.3);
  line(36, height - 36, 36, 36, 1.3);
  text("CEDAR ANNEX / ELECTRICAL SERVICES", 72, 64, 19);
  text("DEVICE LAYOUT AND DISTRIBUTION", 72, 83, 11);
  // Isolated reference symbol is surrounded by 36 × 36 pixels at 150 ppi.
  device(reference.x + reference.width / 2, reference.y + reference.height / 2);
  const top = 142,
    left = 72,
    right = width - 72,
    bottom = height - 108;
  const cols = dense ? 12 : 5,
    rows = dense ? 15 : 8;
  const cw = (right - left) / cols,
    rh = (bottom - top) / rows;
  for (let c = 0; c <= cols; c++) {
    const x = left + c * cw;
    line(x, top, x, bottom, 1.5);
    if (c > 0 && c < cols) line(x + 4, top, x + 4, bottom, 0.6, true);
    if (c < cols) text(String(c + 1), x + 10, top - 8, 10);
  }
  for (let r = 0; r <= rows; r++) {
    const y = top + r * rh;
    line(left, y, right, y, 1.5);
    if (r > 0 && r < rows) line(left, y + 4, right, y + 4, 0.6, true);
  }
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = left + c * cw,
        y = top + r * rh;
      // Room equipment, panel outlines, and circuit runs provide realistic ink.
      line(x + 14, y + 18, x + cw * 0.28, y + 18, 0.8, true);
      line(x + 14, y + 18, x + 14, y + rh * 0.28, 0.8, true);
      line(x + 14, y + rh * 0.28, x + cw * 0.28, y + rh * 0.28, 0.8, true);
      line(x + cw * 0.28, y + 18, x + cw * 0.28, y + rh * 0.28, 0.8, true);
      line(x + cw * 0.52, y + rh * 0.68, x + cw * 0.79, y + rh * 0.68, 0.7, true);
      device(x + cw * 0.52, y + rh * 0.55);
      text(
        "R" + String(r + 1).padStart(2, "0") + "-" + String(c + 1).padStart(2, "0"),
        x + 12,
        y + rh - 12,
        9,
      );
    }
  line(36, height - 88, width - 36, height - 88, 1.2);
  text("CEDAR DRAFTING STUDIO / REVIEW ISSUE", 72, height - 57, 12);
  text("E-" + String(100 + number), width - 180, height - 55, 20);
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  for (let n = 1; n <= 26; n++) {
    const dense = n === 26,
      width = dense ? 2592 : 1728,
      height = dense ? 3456 : 2592;
    const page = pdf.addPage([width, height]);
    if (n !== 1 && n !== 13 && n !== 26 && n % 3 === 0) page.setRotation(degrees(n % 2 ? 270 : 90));
    if (n === 13) {
      const tab = await browser.newPage();
      try {
        // Generate the scan locally. Only a single image is embedded on sheet 13.
        const commands = [];
        const g = {
          line: (x, y, X, Y, weight = 0.8, light = false) =>
            commands.push(["line", x, y, X, Y, weight, light]),
          rect: (x, y, w, h) => commands.push(["rect", x, y, w, h]),
          text: (s, x, y, size = 12) => commands.push(["text", s, x, y, size]),
        };
        draw(g, width, height, n, false);
        const image = await tab.evaluate(
          ({ width, height, commands }) => {
            const canvas = document.createElement("canvas");
            canvas.width = Math.round((width * 150) / 72);
            canvas.height = Math.round((height * 150) / 72);
            const ctx = canvas.getContext("2d");
            ctx.scale(150 / 72, 150 / 72);
            ctx.fillStyle = "#fff";
            ctx.fillRect(0, 0, width, height);
            for (const [op, ...v] of commands) {
              ctx.fillStyle = "#10141a";
              ctx.strokeStyle = "#10141a";
              if (op === "line") {
                const [x, y, X, Y, w, light] = v;
                ctx.strokeStyle = light ? "#525c61" : "#10141a";
                ctx.lineWidth = w;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(X, Y);
                ctx.stroke();
              } else if (op === "rect") ctx.fillRect(...v);
              else {
                const [s, x, y, size] = v;
                ctx.font = size + "px Arial";
                ctx.fillText(s, x, y);
              }
            }
            return canvas.toDataURL("image/png").split(",")[1];
          },
          { width, height, commands },
        );
        const png = await pdf.embedPng(Buffer.from(image, "base64"));
        page.drawImage(png, { x: 0, y: 0, width, height });
      } finally {
        await tab.close();
      }
    } else draw(vector(page, height), width, height, n, dense);
  }
} finally {
  await browser.close();
}
await mkdir(new URL("../.verify/", import.meta.url), { recursive: true });
await writeFile(new URL("../.verify/large.pdf", import.meta.url), await pdf.save());
await writeFile(
  new URL("../.verify/large.json", import.meta.url),
  JSON.stringify({ reference, pages: 26 }, null, 2) + "\n",
);
