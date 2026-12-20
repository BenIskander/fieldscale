import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { cpus, release, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright";

const reportedExecutable = process.env.FIELDSCALE_EXE;
assert.ok(reportedExecutable, "Set FIELDSCALE_EXE to the packaged Fieldscale executable.");
const executablePath = await realpath(reportedExecutable);
assert.ok((await stat(executablePath)).isFile());
const directory = new URL("../.verify/", import.meta.url);
const fixture = fileURLToPath(new URL("large.pdf", directory));
const { reference, pages } = JSON.parse(await readFile(new URL("large.json", directory), "utf8"));
assert.equal(pages, 26);
assert.ok([reference?.x, reference?.y, reference?.width, reference?.height].every(Number.isFinite));
await stat(fixture);

const runs = 3;
const ppi = 150;
const memoryIntervalMs = 100;
const limits = { launchMs: 5000, cancelMs: 1000, peakWorkingSetKiB: 2 * 1024 * 1024 };
const options = { timeout: 180_000 };
const temporaryRoot = await realpath(tmpdir());
const temporaryPrefix = "fieldscale-performance-";

function sampleMemory(app) {
  let active = true;
  let pending = Promise.resolve();
  let peak = 0;
  let samples = 0;
  let peakProcesses = [];
  const errors = [];
  function sample() {
    pending = app
      .evaluate(({ app: electron }) =>
        electron.getAppMetrics().map(({ pid, type, memory }) => ({
          pid,
          type,
          workingSetKiB: memory.workingSetSize,
        })),
      )
      .then((processes) => {
        if (!processes.length || !processes.every(({ workingSetKiB }) => Number.isFinite(workingSetKiB))) {
          throw Error("Electron did not return a working set for every process.");
        }
        const total = processes.reduce((sum, process) => sum + process.workingSetKiB, 0);
        samples++;
        if (total > peak) {
          peak = total;
          peakProcesses = processes;
        }
      })
      .catch((error) => {
        errors.push(error.message);
      });
  }
  async function interval() {
    if (!active) return;
    sample();
    await pending;
    if (active) timer = setTimeout(interval, memoryIntervalMs);
  }
  let timer = setTimeout(interval, 0);
  return async () => {
    active = false;
    clearTimeout(timer);
    await pending;
    sample();
    await pending;
    return { peakWorkingSetKiB: peak, samples, peakProcesses, errors };
  };
}

async function installObserver(page) {
  await page.evaluate(() => {
    const panel = document.querySelector("#symbolSearch");
    const status = panel.querySelector("#searchStatus");
    const runButton = panel.querySelector('[data-search="run"]');
    const runs = [];
    let current;
    window.measurementRuns = runs;
    panel.addEventListener(
      "click",
      (event) => {
        const action = event.target.closest("[data-search]")?.dataset.search;
        if (action === "run") {
          current = { start: performance.now(), statuses: [], cancelStart: null, complete: false };
          runs.push(current);
        }
        if (action === "cancel" && current) current.cancelStart = performance.now();
      },
      { capture: true },
    );
    new MutationObserver((records) => {
      for (const record of records) {
        const text = Array.from(record.addedNodes)
          .map((node) => node.textContent)
          .join("")
          .trim();
        if (text && current && !current.complete) current.statuses.push({ text, at: performance.now() });
      }
      if (current && current.statuses.length && !runButton.hidden && !runButton.disabled) {
        current.complete = true;
      }
    }).observe(status, { childList: true });
  });
}

async function waitForScan(page, index) {
  await page.waitForFunction((i) => window.measurementRuns[i]?.complete, index, options);
  const scan = await page.evaluate((i) => window.measurementRuns[i], index);
  assert.ok(scan.statuses.length, "Run produced no renderer status.");
  return scan;
}

function completeScan(scan, expectedPages) {
  const last = scan.statuses.at(-1);
  assert.match(last.text, new RegExp(`^Searched ${expectedPages} sheets? · none skipped\\.`), last.text);
  const tiles = new Map();
  for (const { text, at } of scan.statuses) {
    const fields = text.match(/^Sheet (\d+)\s*·\s*(\d+)\/(\d+) tiles\b/);
    if (!fields) continue;
    const [, page, index, total] = fields.map(Number);
    const history = tiles.get(page) ?? [];
    history.push({ index, total, at });
    tiles.set(page, history);
  }
  assert.deepEqual(
    [...tiles.keys()],
    Array.from({ length: expectedPages }, (_, index) => index + 1),
  );
  let prior = scan.start;
  const perPage = Array.from(tiles, ([page, history]) => {
    const final = history.at(-1);
    assert.ok(final.total > 0, `Sheet ${page} reported no tiles.`);
    assert.ok(
      history.every(({ total }) => total === final.total),
      `Sheet ${page} changed tile totals.`,
    );
    assert.deepEqual(
      history.map(({ index }) => index),
      Array.from({ length: final.total + 1 }, (_, index) => index),
      `Sheet ${page} progress skipped tiles.`,
    );
    const timing = { page, tiles: final.total, ms: final.at - prior };
    prior = final.at;
    return timing;
  });
  return { ms: last.at - scan.start, perPage, tiles: perPage.reduce((total, row) => total + row.tiles, 0) };
}

async function paperPosition(page, x, y) {
  return page.locator("#stage svg").evaluate(
    (svg, [x, y]) => {
      const position = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM());
      return { clientX: position.x, clientY: position.y };
    },
    [x, y],
  );
}

async function clickPaper(page, x, y) {
  const { clientX, clientY } = await paperPosition(page, x, y);
  await page.mouse.click(clientX, clientY);
}

async function boxTemplate(page) {
  const middle = await paperPosition(
    page,
    reference.x + reference.width / 2,
    reference.y + reference.height / 2,
  );
  await page.mouse.move(middle.clientX, middle.clientY);
  // Zoom around this small mark before delivering physical pointer events.
  for (let step = 0; step < 7; step++) await page.mouse.wheel(0, -150);
  await page.waitForFunction(() => {
    const matrix = document.querySelector("#stage svg").getScreenCTM();
    return Math.hypot(matrix.a, matrix.b) > 1;
  });
  await clickPaper(page, reference.x, reference.y);
  await clickPaper(page, reference.x + reference.width, reference.y + reference.height);
  await page.locator("#fit").click();
}

async function runIteration(iteration) {
  const profile = await mkdtemp(join(temporaryRoot, temporaryPrefix));
  const result = { iteration };
  let app;
  let stopMemory;
  try {
    const started = performance.now();
    app = await _electron.launch({ executablePath, args: [`--user-data-dir=${profile}`] });
    stopMemory = sampleMemory(app);
    const page = await app.firstWindow();
    page.setDefaultTimeout(30_000);
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await Promise.all([
      page.locator("#rows [data-id]").first().waitFor(),
      page.locator("#stage canvas").waitFor(),
    ]);
    result.launchMs = performance.now() - started;
    const information = await app.evaluate(({ app: electron }) => ({
      name: electron.getName(),
      version: electron.getVersion(),
      userData: electron.getPath("userData"),
      electron: process.versions.electron,
    }));
    assert.equal(
      resolve(information.userData).toLowerCase(),
      resolve(profile).toLowerCase(),
      "App did not use the fresh profile.",
    );
    result.app = { name: information.name, version: information.version, electron: information.electron };

    await page.locator("#file").setInputFiles(fixture);
    await page.locator("#filename").getByText(basename(fixture), { exact: true }).waitFor();
    await page.waitForFunction((count) => document.querySelector("#sheet")?.options.length === count, pages);
    await page.locator("[data-tool=search]").click();
    const panel = page.locator("#symbolSearch");
    const action = (name) => panel.locator(`[data-search="${name}"]`);
    await action("box").click();
    await boxTemplate(page);
    await panel.locator("[name=last]").fill(String(pages));
    await panel.locator("[name=ppi]").fill(String(ppi));
    result.searchSettings = {
      first: Number(await panel.locator("[name=first]").inputValue()),
      last: Number(await panel.locator("[name=last]").inputValue()),
      ppi: Number(await panel.locator("[name=ppi]").inputValue()),
      threshold: Number(await panel.locator("[name=threshold]").inputValue()),
      rotate: await panel.locator("[name=rotate]").isChecked(),
      scale: await panel.locator("[name=scale]").isChecked(),
    };
    assert.equal(result.searchSettings.ppi, ppi);
    await installObserver(page);

    console.log(
      `Run ${iteration}/${runs} · first sheet ${Math.round(result.launchMs)} ms · scanning all ${pages} sheets`,
    );
    await action("run").click();
    const full = await waitForScan(page, 0);
    result.full = completeScan(full, pages);
    assert.equal(await action("page").locator("option:not([hidden])").count(), pages);

    await action("run").click();
    await page.waitForFunction(
      () =>
        window.measurementRuns[1]?.statuses.some(({ text }) => /^Sheet \d+ · [1-9]\d*\/\d+ tiles/.test(text)),
      null,
      options,
    );
    const cancelIssued = performance.now();
    await action("cancel").click();
    const canceled = await waitForScan(page, 1);
    result.cancelEndToEndMs = performance.now() - cancelIssued;
    const canceledStatus = canceled.statuses.at(-1);
    assert.match(canceledStatus.text, /^Search canceled\. No partial results kept\./);
    assert.ok(canceled.cancelStart !== null && canceled.cancelStart <= canceledStatus.at);
    result.cancelMs = canceledStatus.at - canceled.cancelStart;
    assert.equal(await action("commit").isVisible(), false);

    await panel.locator("[name=last]").fill("1");
    await action("run").click();
    result.rerun = completeScan(await waitForScan(page, 2), 1);
    assert.equal(await action("page").locator("option:not([hidden])").count(), 1);
    assert.deepEqual(pageErrors, []);
    result.ok = true;
  } catch (error) {
    result.error = error.message;
  } finally {
    try {
      if (stopMemory) result.memory = await stopMemory();
      if (app) await app.close();
    } catch (error) {
      result.cleanupError = error.message;
    }
    try {
      const root = await realpath(profile);
      assert.equal(resolve(dirname(root)).toLowerCase(), resolve(temporaryRoot).toLowerCase());
      assert.ok(basename(root).startsWith(temporaryPrefix));
      await rm(root, { recursive: true, maxRetries: 5, retryDelay: 100 });
    } catch (error) {
      result.profileCleanupError = error.message;
    }
  }
  return result;
}

function statistics(values) {
  if (values.length !== runs) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return { median: sorted[1], worst: sorted[2] };
}

const results = [];
for (let i = 1; i <= runs; i++) {
  const run = await runIteration(i);
  results.push(run);
  console.log(
    run.ok
      ? `Run ${i}/${runs} · scan ${Math.round(run.full.ms)} ms · cancel ${run.cancelMs.toFixed(2)} ms · peak ${Math.round(run.memory?.peakWorkingSetKiB / 1024)} MiB`
      : `Run ${i}/${runs} failed · ${run.error}`,
  );
}

const metric = (name) => statistics(results.map(name).filter(Number.isFinite));
const summary = {
  launchMs: metric((r) => r.launchMs),
  fullScanMs: metric((r) => r.full?.ms),
  cancelMs: metric((r) => r.cancelMs),
  cancelEndToEndMs: metric((r) => r.cancelEndToEndMs),
  peakWorkingSetKiB: metric((r) => r.memory?.peakWorkingSetKiB),
  rerunMs: metric((r) => r.rerun?.ms),
  perPageMs: Array.from({ length: pages }, (_, index) => ({
    page: index + 1,
    ...metric((r) => r.full?.perPage[index]?.ms),
  })),
};
const checks = {
  process: results.every((r) => r.ok && !r.cleanupError && !r.profileCleanupError),
  launch: !!summary.launchMs && summary.launchMs.worst <= limits.launchMs,
  cancellation: !!summary.cancelMs && summary.cancelMs.worst <= limits.cancelMs,
  memory:
    !!summary.peakWorkingSetKiB &&
    summary.peakWorkingSetKiB.worst < limits.peakWorkingSetKiB &&
    results.every((r) => r.memory.samples >= 2 && r.memory.errors.length === 0),
};
await mkdir(directory, { recursive: true });
await writeFile(
  new URL("performance.json", directory),
  `${JSON.stringify(
    {
      measuredAt: new Date().toISOString(),
      machine: { platform: process.platform, release: release(), cpu: cpus()[0]?.model.trim() },
      limits,
      pages,
      ppi,
      memoryIntervalMs,
      checks,
      summary,
      results,
      definitions: {
        launchMs: "Host time from Playwright launch request to a visible populated takeoff and PDF canvas.",
        fullScanMs: "Renderer time from Run click to the completed all-sheets status.",
        perPageMs: "Renderer arrival time since the previous page's final tile, or since Run for sheet 1.",
        cancelMs: "Renderer time from the Cancel click to the cancellation acknowledgment.",
        cancelEndToEndMs: "Host time from initiating the Cancel click to observing the cancellation status.",
        peakWorkingSetKiB:
          "Largest sampled sum across Electron process metrics after the inspector attaches. Shared pages can count more than once.",
      },
    },
    null,
    2,
  )}\n`,
);
console.log(`Performance checks ${JSON.stringify(checks)}. Results in .verify/performance.json.`);
assert.ok(Object.values(checks).every(Boolean), "One or more performance checks failed.");
