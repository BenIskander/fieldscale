# Validation

Use npm run typecheck, npm run lint, npm test and npm run build. Serve the production output with node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 48238 --strictPort and run npm run smoke. Inspect rendering and errors with Edge.

A 40 × 30 ft slab minus an 8 × 6 ft opening measures 1,152 SF. The outer boundary stays 140 ft when the opening widens to 10 ft. Net area becomes 1,140 SF. Test undo, separate trim and volume and independent known dimensions.

## Manual acceptance

Run npm run verify with Node 24 and Edge. The command generates PDFs, type-checks, lints, requires real unskipped unit tests, builds and starts two temporary servers. It runs production smoke, drawing and recovery workflows plus isolated viewer and storage checks.

Reference calculations use 24 PDF points per foot. Area and perimeter assertions use a relative or absolute tolerance of 1e-8. Polygon contact uses 1e-7 paper points. Duplicate matching uses 1e-6 points for exact and 3 points for nearby locations. Independent reference checks reject a second segment confined to a band of two paper points or 5% of the shorter reference length, whichever is larger. Scale discrepancy starts at 0.5%. The program cannot determine whether a reviewer chose a genuine issued dimension. Pointer error measurements apply to synthetic mouse dispatch on controlled plans.

## Quantity and workbook acceptance

Install the pinned workbook packages with `node tools/python-setup.mjs` before running the suite. Use `npm run verify` on a Windows machine with Edge, Python 3.13 and Node 24. This includes independent XML readback and a simulated row sort with translated relative formulas. The checks use invented inputs and never open estimator-edited files. The sort check uses openpyxl. Native Excel recalculation and sorting still need an operator check.

| Willow Creek | 8 ft opening | 10 ft opening | Undo |
| --- | ---: | ---: | ---: |
| Net area, SF | 1,152 | 1,140 | 1,152 |
| Outer / inner / total, LF | 140 / 28 / 168 | 140 / 32 / 172 | 140 / 28 / 168 |
| Concrete before waste, CF | 576 | 570 | 576 |
| Concrete with 5% waste, CY | 22.4 | 22⅙ | 22.4 |
| Flooring with 10% waste, SF | 1,267.2 | 1,254 | 1,267.2 |
| Trim, LF | 134 | 134 | 134 |
| Fixtures, EA | 12 | 12 | 12 |
| Approved lines before reapproval | 4 | 2 | 2 |

Source edits invalidate only affected outputs. Validate revision transfer, undo, redo, reapproval, CSV and both Excel layouts against unrounded quantities. Reject empty final handoffs, unresolved scope, stale evidence, duplicate records, malformed imports and missing documented divisions for BOQ. The Windows tests exercise two simultaneous-writer scenarios, including a new spreadsheet destination created during the final write.

## Symbol search protocol

Run npm run verify. The Cedar Annex set is generated inside .verify. Check actual 2400 × 3600 page rasters at 100 ppi, 36 px template, quarter turns and 85% threshold. Require one match within five paper points of every synthetic visual target, no distractor hits, an empty third page and abort acknowledgement within one second. Treat identical legend and schedule matches as false positives for installed takeoff. Willow Creek uses an 82% threshold and two explicit legend exclusions. These controlled regression measurements are separate from field evaluation.

Before evaluating learning, reserve unseen projects and split by project family. No corrections from held-out pages may train a model. Associate predictions one to one on sheet and class at IoU ≥ 0.50. Count unmatched predictions and duplicates as false positives and misses as false negatives. Report empty denominators as unavailable. Record raw precision, recall, F1, legend and schedule leakage, counts, quantity and export errors, unit errors, settings, model, hardware and timing by class and project. Keep empty pages separate. Compare manual, baseline and learned workflows with order counterbalanced and all correction time included. Require at least five authorized, previously unseen project families, at least 200 installed targets, ≥95% precision, ≥90% recall, ≤1% leakage, 20% lower median review time and no worse corrected errors. Require at least two percentage points F1 gain over baseline with no slower review or worse corrected counts to promote learning. No current field evidence.

## Controlled v0.3 results

The first Cedar Annex run returned three near-lookalikes at 94.45% similarity. The added interior-stroke check rejected the same three without changing the 85% threshold. Independent Edge retest took 991 ms for 18 tiles on three 24 × 36 in sheets, with a 1.2 ms mid-scan abort. Every seam, corner, rotated and adjacent visual target appeared once. The blank sheet had no detections. For installed work the raw set had nine true positives, two false positives and zero misses. Both non-installed examples leaked into the raw set. Manual review left nine. Willow Creek had 12 true positives, two false positives and no misses. Both key examples scored above 97%. Manual review left 12 with no new suggestions on rescan. This illustrates why threshold alone cannot reliably distinguish a key from field work.

These single-run measurements establish a synthetic baseline. No speedup or general accuracy claim follows. An induced offline worker failure was corrected by bundling the PDF worker source and inlining the matcher worker. The browser test disables network access for a fresh blank-page search after application load.

## Local assistance acceptance

The generated Cedar Annex scope PDF contains eight native strings, seven image-only strings and a blank page. Exact text and citations must match on all 15 fragments. The sparse-text OCR mode dropped a final period. Automatic layout segmentation recovered the exact text. Verify negation, fractional imperial dimensions, superseded references, two conflicting pairs, schedule notes and blank OCR. The explicit trace test counts one click on a note containing twelve fixtures. No other scope is inferred.

Evaluation protocol 4553e1e70df773c0dd47f99503e08081cb4344e9521b46872639b9f6a7d25b2b uses Willow Creek training data only, with 12 included and two excluded positions. Cedar Annex was withheld from classifier training. This is an engineering test and Cedar was used to tune the matcher. A threshold of 0.50 tests hypothetical filtering. The product only shows optional ranks.

|Held-out synthetic result|TP|FP|FN|Precision|Recall|F1|
|---|---:|---:|---:|---:|---:|---:|
|Visual baseline|9|2|0|81.82%|100%|90%|
|Learned cutoff|7|2|2|77.78%|77.78%|77.78%|

The apparent learned count error was zero because two misses canceled two false positives. Both methods leaked two of two non-installed examples. The negative 12.22 percentage point F1 difference fails promotion. Changing one training label moved a score from 0.581 to 0.391. Empty-page rates are unavailable. Human effort, real projects and field readiness remain unverified.

## Packaged validation on Windows x64

Follow the [source build instructions](README.md#run-locally). For the unpacked application, run `npm run windows -- --dir` and set `FIELDSCALE_EXE` to the absolute path of `.verify/windows/win-unpacked/Fieldscale.exe`. Run `node tests/desktop.mjs` and `node tests/desktop-analysis.mjs`. These automate file selections with real archive and workbook I/O. For the large synthetic test run `node tools/large.mjs` and `node tools/performance.mjs`.

In a disposable offline Windows guest, test the previous application upgrade, launch, optional association, creation of two fictional projects, abrupt termination, recovery into copies, export, reinstall, shell activation, reopen and uninstall. Verify original projects, exports and profile data remain. Repeat with an existing unrelated file handler. The guest-only harness requires its own test driver, which is separate from the installed application. Also interrupt a temporary archive write in isolation and verify the earlier project remains readable.

| Three packaged runs | Median | Worst | Budget |
| --- | ---: | ---: | ---: |
| Launch to visible usable sheet | 569 ms | 590 ms | 5 s |
| Full scan | 18.827 s | 23.051 s | Recorded |
| End-to-end cancellation | 41.5 ms | 42.9 ms | 1 s |
| Sampled process tree | 1,366 MiB | 1,397 MiB | Below 2 GiB |

Ryzen AI MAX+ 395, Windows 11 Pro 26300, cold profiles with OS caches retained. Each run finished 535 tiles across all 26 synthetic sheets at 150 ppi, with 25 sheets at 24 × 36 inches, one denser 36 × 48, mixed rotations and a scanned sheet. Each cancellation was followed by a successful single-sheet scan. Sampling at 100 ms can miss brief peaks and include shared pages more than once. The drawing run processed 1.38 sheets/s or 28.4 tiles/s at the median. The earlier controlled 100 ppi job processed 18 tiles on three sheets in 0.848 s. Different drawings, runtime and resolution prevent inferring a speedup.

## Independent evidence scoring

Follow [the field protocol](docs/FIELD_PROTOCOL.md) before collecting any data. Use anonymous identifiers. Keep inputs and reports in a private folder outside the repository. On Windows, feed UTF-8 JSON to Node through standard input. Example with fictional data only

```powershell
Get-Content -Raw -Encoding UTF8 "$HOME\FieldscaleStudies\study.json" | node tools/field-validation.mjs
```

```json
{
  "projects": [{"id":"P1","family":"F1","sheets":[{"id":"S1","classes":[{
    "id":"light","installed":[[10,10,5,5]],"excluded":[[90,90,5,5]],
    "baseline":[[10,10,5,5],[90,90,5,5]],"learned":[[10,10,5,5],[90,90,5,5]]
  }]}]}],
  "trials": [{"project":"P1","sheet":"S1","class":"light","reviewer":"R1",
    "order":["manual","baseline","learned"],
    "manual":{"seconds":20,"count":1},"baseline":{"seconds":19,"count":1},"learned":{"seconds":21,"count":1}}]
}
```

Boxes are upright paper x, y, width and height in one coordinate system. Include all raw predictions, duplicates and empty arrays. The rank-only workflow retains the same raw pool. Use an empty trials array when timings are unavailable. For repeated-measures trials use one matched task per reviewer, project, sheet and class. For different reviewers per method retain separate logs and analyze those trials separately. Include units, rates, correction time, removals, misses, model versions, separate legend and schedule counts and signed export discrepancies on the protocol sheets.

The CLI computes maximum one-to-one matches at IoU ≥0.50 by project, sheet and class. It separately matches non-installed examples for combined leakage. Undefined ratios are null. The eligible flag screens sample counts and balanced positions for manual review only. It cannot establish independence, trade diversity, annotation quality, targets met, promotion or bid readiness. No automatic training or project changes.
