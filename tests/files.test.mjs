import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import files from "../desktop/files.cjs";
import { pack, unpack } from "../src/archive.ts";

const projectPdf = await fs.readFile(new URL("../public/sample.pdf", import.meta.url));
const hash = createHash("sha256").update(projectPdf).digest("hex");
const desktopModule = fileURLToPath(new URL("../desktop/files.cjs", import.meta.url));
const root = await fs.realpath(tmpdir());
const prefix = "fieldscale-files-test-";
const tempPattern = /^\.fieldscale-.*\.tmp$/;

async function directory(t) {
  const fixture = await fs.mkdtemp(join(root, prefix));
  t.after(async () => {
    const path = await fs.realpath(fixture);
    assert.equal(resolve(dirname(path)), resolve(root));
    assert.ok(basename(path).startsWith(prefix));
    await fs.rm(path, { recursive: true, maxRetries: 5, retryDelay: 100 });
  });
  return fixture;
}

async function archive(label) {
  return Buffer.from(
    await pack(
      {
        version: 1,
        hash,
        label,
        revision: "Original",
        id: "scope-test",
        sheets: {},
        events: [],
      },
      projectPdf,
    ),
  );
}

test("creates and atomically replaces a project from a verified sibling temporary file", async (t) => {
  const dir = await directory(t);
  const file = join(dir, "Synthetic estimate.fieldscale");
  const original = await archive("Original");
  const edited = await archive("Edited");
  assert.equal(await files.save(file, original), basename(file));
  assert.deepEqual(await files.readInput(file), { name: basename(file), data: original });
  const rename = fs.rename;
  const handoff = t.mock.method(fs, "rename", async (temporary, destination) => {
    assert.match(basename(temporary), tempPattern);
    assert.equal(dirname(temporary), dir);
    assert.equal(destination, file);
    assert.deepEqual(await fs.readFile(file), original);
    assert.deepEqual(await fs.readFile(temporary), edited);
    return rename(temporary, destination);
  });
  assert.equal(await files.save(file, edited), basename(file));
  assert.equal(handoff.mock.callCount(), 1);
  assert.deepEqual(await fs.readFile(file), edited);
  assert.equal((await unpack(await fs.readFile(file))).project.label, "Edited");
  assert.deepEqual(await fs.readdir(dir), [basename(file)]);
});

test("refuses stale overwrites or recreation of a previously opened project deleted externally", async (t) => {
  const dir = await directory(t);
  const file = join(dir, "Stale.fieldscale");
  const original = await archive("Original");
  const external = await archive("External edit");
  await fs.writeFile(file, original);
  await files.readInput(file);
  await fs.writeFile(file, external);
  await assert.rejects(files.save(file, original), /changed outside Fieldscale/i);
  assert.deepEqual(await fs.readFile(file), external);
  await fs.unlink(file);
  await assert.rejects(files.save(file, original), /changed outside Fieldscale/i);
  assert.deepEqual(await fs.readdir(dir), []);
});

test("keeps an external revision that arrives while the temporary copy is being prepared", async (t) => {
  const dir = await directory(t);
  const file = join(dir, "Concurrent.fieldscale");
  const original = await archive("Original");
  const external = await archive("External edit");
  await files.save(file, original);
  const open = fs.open;
  t.mock.method(fs, "open", async (temporary, ...options) => {
    if (dirname(temporary) === dir && tempPattern.test(basename(temporary)))
      await fs.writeFile(file, external);
    return open(temporary, ...options);
  });
  const edited = await archive("New local work");
  await assert.rejects(files.save(file, edited), /destination changed/i);
  assert.deepEqual(await fs.readFile(file), external);
  assert.deepEqual(await fs.readdir(dir), [basename(file)]);
});

test("rejects unsupported extensions, invalid save payloads, directories and absent parents", async (t) => {
  const dir = await directory(t);
  const text = join(dir, "Source.txt");
  const folder = join(dir, "Directory.fieldscale");
  const absent = join(dir, "Missing parent", "Project.fieldscale");
  const bytes = await archive("Original");
  await fs.writeFile(text, bytes);
  await fs.mkdir(folder);
  await assert.rejects(files.readInput(text), /PDF or Fieldscale/i);
  await assert.rejects(files.readInput(folder), /invalid file/i);
  await assert.rejects(files.readInput(absent), { code: "ENOENT" });
  await assert.rejects(files.save(join(dir, "Archive.pdf"), bytes), /invalid save request/i);
  await assert.rejects(files.save(join(dir, "Archive.fieldscale"), "not bytes"), /invalid save request/i);
  await assert.rejects(
    files.save(join(dir, "Archive.fieldscale"), new Uint8Array()),
    /invalid save request/i,
  );
  await assert.rejects(files.save(folder, bytes), /different destination/i);
  await assert.rejects(files.save(absent, bytes), { code: "ENOENT" });
  assert.deepEqual((await fs.readdir(dir)).sort(), [basename(folder), basename(text)].sort());
});

test("failed verification or rename preserves the prior bytes, removes the temp and permits a retry", async (t) => {
  const dir = await directory(t);
  const file = join(dir, "Retry.fieldscale");
  const original = await archive("Prior");
  const next = await archive("Next");
  await files.save(file, original);
  const open = fs.open;
  const fault = t.mock.method(fs, "open", async (temporary, ...options) => {
    const handle = await open(temporary, ...options);
    if (dirname(temporary) === dir && tempPattern.test(basename(temporary))) {
      const writer = handle.writeFile.bind(handle);
      t.mock.method(handle, "writeFile", (bytes) => writer(bytes.subarray(0, 12)));
    }
    return handle;
  });
  await assert.rejects(files.save(file, next), /temporary copy failed verification/i);
  assert.deepEqual(await fs.readFile(file), original);
  assert.deepEqual(await fs.readdir(dir), [basename(file)]);
  fault.mock.restore();

  const publish = t.mock.method(fs, "rename", async () => {
    throw Object.assign(new Error("Simulated file lock at publish"), { code: "EBUSY" });
  });
  await assert.rejects(files.save(file, next), { code: "EBUSY" });
  assert.deepEqual(await fs.readFile(file), original);
  assert.deepEqual(await fs.readdir(dir), [basename(file)]);
  publish.mock.restore();
  await files.save(file, next);
  assert.deepEqual(await fs.readFile(file), next);
});

test("a terminated writer leaves the last project readable while the incomplete temp stays separate", async (t) => {
  const dir = await directory(t);
  const file = join(dir, "Interrupted.fieldscale");
  const original = await archive("Prior");
  await files.save(file, original);

  const child = spawn(
    process.execPath,
    [
      "--input-type=commonjs",
      "--eval",
      `
    const fs = require("node:fs/promises");
    const { save } = require(process.argv[1]);
    const open = fs.open;
    fs.open = async (...args) => {
      const handle = await open(...args);
      const write = handle.writeFile.bind(handle);
      handle.writeFile = async (bytes) => {
        await write(bytes.subarray(0, 8));
        await handle.sync();
        process.send({ temporary: args[0] });
        // Keep the test child alive after flushing until the parent kills it.
        await new Promise(() => {setInterval(() => {},1000)});
      };
      return handle;
    };
    save(process.argv[2], Buffer.from("Synthetic replacement payload"))
      .catch((error) => { process.send({ error: error.message }); process.exitCode = 1; });
  `,
      desktopModule,
      file,
    ],
    { stdio: ["ignore", "ignore", "inherit", "ipc"] },
  );
  const closed = once(child, "close");
  try {
    const [stage] = await once(child, "message", { signal: AbortSignal.timeout(8000) });
    assert.equal(stage.error, undefined);
    assert.equal(dirname(stage.temporary), dir);
    assert.match(basename(stage.temporary), tempPattern);
    assert.deepEqual(await fs.readFile(stage.temporary), Buffer.from("Syntheti"));
    assert.equal(child.kill(), true);
    await closed;
    assert.deepEqual((await files.readInput(file)).data, original);
    assert.equal((await unpack(await fs.readFile(file))).project.label, "Prior");
    assert.deepEqual((await fs.readdir(dir)).sort(), [basename(stage.temporary), basename(file)].sort());
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  }
});

test("spreadsheet exports never read or replace existing workbooks", async (t) => {
  const dir = await directory(t);
  for (const ext of ["xlsx", "csv"]) {
    const f = join(dir, "new." + ext),
      original = Buffer.from("private test sentinel");
    await files.save(f, original);
    await assert.rejects(files.save(f, Buffer.from("replacement")), /fresh export/);
    assert.deepEqual(await fs.readFile(f), original);
    const other = join(dir, "race." + ext);
    const link = fs.link;
    try {
      fs.link = async (src, dest) => {
        await fs.writeFile(dest, original, { flag: "wx" });
        return link(src, dest);
      };
      await assert.rejects(files.save(other, Buffer.from("replacement")), /EEXIST/);
      assert.deepEqual(await fs.readFile(other), original);
    } finally {
      fs.link = link;
    }
  }
});
