import { build, Platform, Arch } from "electron-builder";
import { resolve } from "node:path";
import { readFileSync, writeFileSync, cpSync, mkdirSync, mkdtempSync, existsSync } from "node:fs";
import { bundlePython } from "./python-runtime.mjs";
const version = JSON.parse(readFileSync("package.json")).version;
const electronVersion = JSON.parse(readFileSync("node_modules/electron/package.json")).version;
if (
  process.platform !== "win32" ||
  process.arch !== "x64" ||
  !existsSync("node_modules/electron/dist/electron.exe")
)
  throw Error("Install the Electron runtime for Windows x64 first.");
mkdirSync(".verify", { recursive: true });
const stage = mkdtempSync(resolve(".verify/stage-"));
for (const file of ["main.cjs", "files.cjs", "preload.cjs", "workbook.cjs"])
  cpSync("desktop/" + file, stage + "/" + file);
cpSync("dist", stage + "/dist", { recursive: true });
cpSync("PLAN-REVIEW-LICENSE.txt", stage + "/PLAN-REVIEW-LICENSE.txt");
cpSync("README.md", stage + "/README.md");
cpSync("LICENSE", stage+"/LICENSE");
cpSync("node_modules/@tesseract.js-data/eng/package.json",stage+"/licenses/english-data-package.json");
for (const name of [
  "@fontsource-variable/inter",
  "decimal.js",
  "fflate",
  "lucide",
  "pdfjs-dist",
  "tesseract.js",
  "tesseract.js-core",
]) {
  for (const file of ["LICENSE", "LICENSE.txt", "LICENSE.md", "LICENSE-MIT", "LICENSE.MD", "OFL.txt"]) {
    if (existsSync("node_modules/" + name + "/" + file))
      cpSync("node_modules/" + name + "/" + file, stage + "/licenses/" + name + "/" + file);
  }
}
writeFileSync(
  stage + "/package.json",
  JSON.stringify({
    name: "fieldscale",
    productName: "Fieldscale",
    version,
    author: "Ben Iskander",
    description: "Fieldscale local takeoff and estimating · validation build",
    main: "main.cjs",
  }),
);
const target = process.argv.includes("--dir") ? "dir" : "nsis";
const runtime = mkdtempSync(resolve(".verify/python-"));
await bundlePython(runtime);
await build({
  projectDir: stage,
  targets: Platform.WINDOWS.createTarget([target], Arch.x64),
  publish: "never",
  config: {
    extraResources: [{ from: runtime, to: "python" }],
    appId: "com.beniskander.fieldscale",
    productName: "Fieldscale",
    electronVersion,
    electronDist: resolve("node_modules/electron/dist"),
    npmRebuild: false,
    asar: true,
    directories: { output: resolve(target === "dir" ? ".verify/windows" : ".verify/installer") },
    win: { signExecutable: false, icon: resolve("desktop/fieldscale.ico") },
    nsis: {
      perMachine: false,
      oneClick: false,
      allowElevation: false,
      createDesktopShortcut: true,
      deleteAppDataOnUninstall: false,
      include: resolve("desktop/association.nsh"),
      artifactName: "FieldscaleSetup.exe",
    },
  },
});
