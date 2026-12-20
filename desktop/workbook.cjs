const { execFile } = require("node:child_process");
const path = require("node:path");
let active = false;
async function generate(payload, runtime) {
  if (active || typeof payload !== "string" || Buffer.byteLength(payload) > 8 * 1024 * 1024)
    throw Error("Export busy or input too large.");
  active = true;
  try {
    return await new Promise((resolve, reject) => {
      const script = runtime
        ? path.join(runtime, "workbook.py")
        : path.resolve(__dirname, "../tools/workbook.py");
      const job = execFile(
        runtime ? path.join(runtime, "python.exe") : "python",
        ["-I", "-B", script],
        { windowsHide: true, timeout: 120000, maxBuffer: 48 * 1024 * 1024, encoding: "buffer" },
        (error, bytes) =>
          error || bytes[0] !== 80 || bytes[1] !== 75
            ? reject(Error("Local workbook validation failed. Check the export fields and runtime."))
            : resolve(bytes),
      );
      job.stdin.on("error", () => reject(Error("Workbook input failed.")));
      job.stdin.end(payload, "utf8");
    });
  } finally {
    active = false;
  }
}
module.exports = { generate };
