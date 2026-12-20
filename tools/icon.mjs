import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage();
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const pngs = await page.evaluate(
    (sizes) =>
      sizes.map((n) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = n;
        const ctx = canvas.getContext("2d");
        ctx.scale(n / 30, n / 30);
        ctx.fillStyle = "#105a48";
        ctx.beginPath();
        ctx.roundRect(0, 0, 30, 30, 7);
        ctx.fill();
        ctx.transform(1, -0.25, 0, 1, 0, 3.75);
        ctx.fillStyle = "#ddff91";
        ctx.fillRect(7, 7, 16, 4);
        ctx.fillRect(7, 7, 4, 17);
        ctx.fillRect(10, 15, 10, 3);
        return canvas.toDataURL().split(",")[1];
      }),
    sizes,
  );
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  const blocks = pngs.map((src, i) => {
    const bytes = Buffer.from(src, "base64");
    const p = 6 + 16 * i;
    header[p] = sizes[i] % 256;
    header[p + 1] = sizes[i] % 256;
    header.writeUInt16LE(1, p + 4);
    header.writeUInt16LE(32, p + 6);
    header.writeUInt32LE(bytes.length, p + 8);
    header.writeUInt32LE(offset, p + 12);
    offset += bytes.length;
    return bytes;
  });
  writeFileSync("desktop/fieldscale.ico", Buffer.concat([header, ...blocks]));
} finally {
  await browser.close();
}
