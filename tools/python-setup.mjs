import { spawnSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import {
  checkPythonDependencies,
  dependencyPath,
  pinnedDependencies,
  python,
  requirementsPath,
} from "./python-runtime.mjs";

await pinnedDependencies();
try {
  await checkPythonDependencies();
  console.log("Pinned Python workbook dependencies are already staged.");
} catch {
  await mkdir(dependencyPath, { recursive: true });
  const pip = spawnSync(python, ["-I", "-B", "-m", "pip", "--isolated", "--version"], {
    stdio: "ignore",
    windowsHide: true,
  });
  if (pip.error) throw pip.error;
  const executable = pip.status === 0 ? python : process.env.FIELDSCALE_UV || "uv";
  const args =
    pip.status === 0
      ? [
          "-I",
          "-B",
          "-m",
          "pip",
          "--isolated",
          "install",
          "--no-cache-dir",
          "--disable-pip-version-check",
          "--no-compile",
          "--upgrade",
        ]
      : ["--no-config", "--no-cache", "pip", "install", "--python", python, "--upgrade"];
  const install = spawnSync(
    executable,
    [...args, "--no-deps", "--only-binary", ":all:", "--target", dependencyPath, "-r", requirementsPath],
    { stdio: "inherit", windowsHide: true },
  );
  if (install.error) throw install.error;
  if (install.status !== 0) throw Error("Installing the pinned workbook dependencies failed.");
  await checkPythonDependencies();
}
