const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const digest = (data) => createHash("sha256").update(data).digest("hex");
const seen = new Map(),
  writing = new Set();
const limit = 273 * 1024 * 1024;
function local(file) {
  if (!path.isAbsolute(file) || /^[/\\]{2}/.test(file) || file.slice(2).includes(":"))
    throw Error("Choose a local file.");
  return path.normalize(file).toLowerCase();
}
async function readInput(file) {
  const key = local(file);
  if (!/\.(fieldscale|pdf)$/i.test(key)) throw Error("Choose a PDF or Fieldscale project.");
  const info = await fs.lstat(file);
  if (!info.isFile() || info.size > limit) throw Error("Invalid file or project size.");
  const data = await fs.readFile(file);
  seen.set(key, digest(data));
  return { name: path.basename(file), data };
}
async function existing(file) {
  try {
    const st = await fs.lstat(file);
    if (!st.isFile() || st.size > limit) throw Error("Choose a different destination.");
    return digest(await fs.readFile(file));
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}
async function save(file, data) {
  const key = local(file);
  if (
    !/\.(fieldscale|xlsx|csv)$/i.test(key) ||
    !(data instanceof Uint8Array) ||
    !data.length ||
    data.length > limit
  )
    throw Error("Invalid save request.");
  if (writing.has(key)) throw Error("Save already in progress.");
  writing.add(key);
  const temp = path.join(path.dirname(file), ".fieldscale-" + randomUUID() + ".tmp");
  let created = false;
  try {
    const exportOnly = /\.(xlsx|csv)$/i.test(key);
    if (exportOnly) {
      try {
        await fs.lstat(file);
        throw Error("Choose a fresh export filename.");
      } catch (err) {
        if (err.code !== "ENOENT") throw err;
      }
    }
    const before = exportOnly ? null : await existing(file);
    if (seen.has(key) && seen.get(key) !== before)
      throw Error("File changed outside Fieldscale. Save a separate copy.");
    const fd = await fs.open(temp, "wx");
    created = true;
    try {
      await fd.writeFile(data);
      await fd.sync();
    } finally {
      await fd.close();
    }
    const check = digest(data);
    if ((await existing(temp)) !== check || (!exportOnly && (await existing(file)) !== before))
      throw Error("Destination changed or temporary copy failed verification.");
    if (exportOnly) {
      // Link the verified sibling atomically. Existing targets always fail, even during a race.
      await fs.link(temp, file);
      await fs.unlink(temp);
    } else await fs.rename(temp, file);
    created = false;
    seen.set(key, check);
    return path.basename(file);
  } finally {
    writing.delete(key);
    if (created) await fs.unlink(temp).catch(() => {});
  }
}
module.exports = { readInput, save };
