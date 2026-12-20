import { mkdir, writeFile } from "node:fs/promises";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { chromium } from "playwright";

const width = 1440,
  height = 1000;
const notes = [
  {
    page: 1,
    lines: [
      "GENERAL NOTES - MECHANICAL",
      "P-101: DO NOT INSULATE.",
      "P-101: INSULATE ALL PIPE.",
      "MAINTAIN 1 1/2 IN CLEARANCE AT VALVES.",
      "USE 3/4 IN SUPPORT RODS.",
      "DETAIL 4/A-502 IS SUPERSEDED BY 6/A-503.",
      "EQUIPMENT SCHEDULE",
      "L-201: 12 FIXTURES.",
    ],
  },
  {
    page: 2,
    lines: [
      "GENERAL NOTES - ELECTRICAL",
      "L-202: DO NOT DIM LIGHTS.",
      "L-202: DIM ALL LIGHTS.",
      "PROVIDE 1 1/4 IN CONDUIT.",
      "DETAIL 2/E-401 IS SUPERSEDED BY 3/E-402.",
      "LIGHTING SCHEDULE",
      "L-202: 8 FIXTURES.",
    ],
  },
  { page: 3, lines: [] },
];
const pdf = await PDFDocument.create();
pdf.setTitle("Cedar Annex - Scope notes");
pdf.setCreationDate(new Date("2025-02-12T12:00:00Z"));
pdf.setModificationDate(new Date("2025-02-12T12:00:00Z"));
const font = await pdf.embedFont(StandardFonts.HelveticaBold);
const native = pdf.addPage([width, height]);
for (const [i, line] of notes[0].lines.entries()) {
  native.drawText(line, { x: 100, y: height - 110 - i * 90, size: 32, font, color: rgb(0, 0, 0) });
}
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  const image = await page.evaluate(
    ({ width, height, lines }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width * 2;
      canvas.height = height * 2;
      const ctx = canvas.getContext("2d");
      ctx.scale(2, 2);
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "#000";
      ctx.font = "bold 32px Arial";
      for (const [i, line] of lines.entries()) ctx.fillText(line, 100, 110 + i * 90);
      return canvas.toDataURL("image/png").split(",")[1];
    },
    { width, height, lines: notes[1].lines },
  );
  const scan = await pdf.embedPng(Buffer.from(image, "base64"));
  const page2 = pdf.addPage([width, height]);
  page2.drawImage(scan, { x: 0, y: 0, width, height });
} finally {
  await browser.close();
}
pdf.addPage([width, height]);
await mkdir(new URL("../.verify/", import.meta.url), { recursive: true });
await writeFile(new URL("../.verify/notes.pdf", import.meta.url), await pdf.save());
