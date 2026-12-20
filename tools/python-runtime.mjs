import { execFileSync } from "node:child_process";
import { cp, mkdir, readdir, readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
export const python = process.env.FIELDSCALE_PYTHON || "python";
export const requirementsPath = join(root, "tools", "requirements.txt");
export const dependencyPath = join(root, ".verify", "pydeps");

export async function pinnedDependencies() {
  const requirements = await readFile(requirementsPath, "utf8");
  const pins = requirements
    .split(/\r?\n/)
    .map((line) => line.split("#", 1)[0].trim())
    .filter(Boolean)
    .map((line) => {
      const match = /^([\w-]+)==([0-9]+(?:\.[0-9]+)+)$/.exec(line);
      if (!match) throw Error("Python dependencies must be exact package pins.");
      const [, packageName, version] = match;
      const module = packageName.toLowerCase().replaceAll("-", "_");
      return { module, metadata: module + "-" + version + ".dist-info", version };
    });
  if (!pins.length) throw Error("The workbook dependency file is empty.");
  return pins;
}

export async function checkPythonDependencies(directory = dependencyPath) {
  const dependencies = await pinnedDependencies();
  const directories = new Set(await readdir(directory));
  for (const pin of dependencies) {
    if (!directories.has(pin.module) || !directories.has(pin.metadata)) {
      throw Error("Missing pinned Python dependency " + pin.module + " " + pin.version);
    }
    const metadata = await readFile(join(directory, pin.metadata, "METADATA"), "utf8");
    if (/^Version: (.+)\r?$/m.exec(metadata)?.[1].trim() !== pin.version) {
      throw Error("Dependency metadata does not match the pin for " + pin.module);
    }
  }
  return dependencies.flatMap(({ module, metadata }) => [module, metadata]);
}

const ignored = new Set([
  "__pycache__",
  "site-packages",
  "test",
  "tests",
  "ensurepip",
  "idlelib",
  "tkinter",
  "turtledemo",
]);
const runtimeFilter = (path) => {
  const name = basename(path);
  return !ignored.has(name) && !/\.(pyc|pyo)$/i.test(name);
};
const dependencyFilter = (path) =>
  !/^(__pycache__|direct_url\.json)$/i.test(basename(path)) && runtimeFilter(path);

export async function bundlePython(dest) {
  if (process.platform !== "win32" || process.arch !== "x64") {
    throw Error("Build the bundled Python runtime on Windows x64.");
  }
  const metadata = JSON.parse(
    execFileSync(
      python,
      [
        "-I",
        "-B",
        "-c",
        "import json,struct,sys,sysconfig; print(json.dumps([sys.base_prefix, list(sys.version_info[:2]), struct.calcsize('P'), sysconfig.get_platform()]))",
      ],
      { encoding: "utf8", windowsHide: true },
    ),
  );
  const [prefix, [major, minor], pointerBytes, platform] = metadata;
  if (major !== 3 || minor !== 13 || pointerBytes !== 8 || platform !== "win-amd64") {
    throw Error("Select Windows x64 Python 3.13 before bundling the runtime.");
  }

  const dependencies = await checkPythonDependencies();
  const destination = resolve(dest);
  await mkdir(destination, { recursive: true });
  if ((await readdir(destination)).length)
    throw Error("Use an empty destination for the bundled Python runtime.");
  const copy = (name, options) => cp(join(prefix, name), join(destination, name), options);
  await Promise.all([
    ...[
      "python.exe",
      "python3.dll",
      "python313.dll",
      "vcruntime140.dll",
      "vcruntime140_1.dll",
      "LICENSE.txt",
    ].map((name) => copy(name)),
    copy("DLLs", { recursive: true, filter: runtimeFilter }),
    copy("Lib", { recursive: true, filter: runtimeFilter }),
    cp(join(root, "tools", "workbook.py"), join(destination, "workbook.py")),
  ]);

  const sitePackages = join(destination, "Lib", "site-packages");
  await mkdir(sitePackages);
  await Promise.all(
    dependencies.map((name) =>
      cp(join(dependencyPath, name), join(sitePackages, name), { recursive: true, filter: dependencyFilter }),
    ),
  );

  execFileSync(
    join(destination, "python.exe"),
    [
      "-I",
      "-B",
      "-c",
      "import _decimal, _elementtree, openpyxl, sys; from pathlib import Path; assert Path(openpyxl.__file__).resolve().is_relative_to(Path(sys.base_prefix).resolve())",
    ],
    { cwd: destination, windowsHide: true },
  );
}
