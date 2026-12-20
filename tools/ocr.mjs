import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
const directory = "public/ocr/";
mkdirSync(directory, { recursive: true });
for (const [src, target] of [
  ["tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["tesseract.js/dist/worker.min.js.LICENSE.txt", "worker.min.js.LICENSE.txt"],
  ["tesseract.js/LICENSE.md", "tesseract-license.txt"],
  ["tesseract.js-core/tesseract-core-lstm.wasm.js", "core.wasm.js"],
  ["tesseract.js-core/LICENSE", "core-license.txt"],
  ["@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "eng.traineddata.gz"],
  ["@tesseract.js-data/eng/package.json", "english-package.json"],
])
  copyFileSync("node_modules/" + src, directory + target);
writeFileSync(
  directory + "NOTICE.txt",
  "Tesseract.js, Tesseract.js-core and English LSTM data. See included licenses, English package metadata and https://github.com/tesseract-ocr/tessdata_fast. No remote language downloads.",
);
