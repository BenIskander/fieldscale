import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { createServer, preview } from "vite";
import assert from "node:assert/strict";

function check(args, tests = false) {
  const result = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 180000 });
  process.stdout.write(result.stdout ?? "");
  process.stderr.write(result.stderr ?? "");
  if (result.error) throw result.error;
  assert.equal(result.status, 0, args.join(" "));
  if (tests) {
    const count = Number(result.stdout.match(/# tests (\d+)/)?.[1]);
    assert.ok(count > 0 && result.stdout.includes("# pass " + count + "\n"), "Require real passing tests");
    assert.match(result.stdout, /# skipped 0/);
  }
}
for (const script of ["workbook_contract", "workbook_sort"]) {
  const qa = spawnSync(process.env.FIELDSCALE_PYTHON || "python", ["-I", "-B", "tests/" + script + ".py"], {
    stdio: "inherit",
  });
  assert.equal(qa.status, 0, script);
}
check(["tools/ocr.mjs"]);
check(["tools/notes.mjs"]);
check(["tools/sample.mjs"]);
check(["tools/symbols.mjs"]);
check(["node_modules/typescript/bin/tsc", "--noEmit"]);
check(["node_modules/@biomejs/biome/bin/biome", "lint", "src", "tests", "tools", "--diagnostic-level=error"]);
const files = readdirSync("tests").filter((name) => name.endsWith(".test.mjs"));
assert.ok(files.length >= 6);
check(["--test", "--test-reporter=tap", ...files.map((n) => "tests/" + n)], true);
check(["node_modules/vite/bin/vite.js", "build"]);
const dev = await createServer({ server: { host: "127.0.0.1", port: 48236, strictPort: true } });
await dev.listen();
const prod = await preview({ preview: { host: "127.0.0.1", port: 48238, strictPort: true } });
try {
  const { spawn } = await import("node:child_process");
  for (const file of [
    "smoke",
    "viewer",
    "manual",
    "drawing",
    "recovery",
    "resume",
    "align",
    "bid",
    "manual-bid",
    "editor",
    "revision",
    "assembly",
    "fallback",
    "fullset",
    "search",
    "range",
    "ranking",
    "scope",
    "evaluation",
  ]) {
    const child = spawn(process.execPath, ["tests/" + file + ".mjs"], { stdio: "inherit", timeout: 120000 });
    const code = await new Promise((resolve, reject) => child.once("exit", resolve).once("error", reject));
    assert.equal(code, 0, file);
  }
} finally {
  await prod.close();
  await dev.close();
}
