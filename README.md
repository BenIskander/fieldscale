# Fieldscale

**Measure construction drawings, review scope and hand off verified quantities to Excel.** Fieldscale runs locally on Windows. Your drawings stay on your device.

[Download Windows x64](https://github.com/BenIskander/fieldscale/releases/download/v0.4.1/Fieldscale-0.4.1-Windows-x64.exe) · [Release notes](https://github.com/BenIskander/fieldscale/releases/tag/v0.4.1) · [Checksums](https://github.com/BenIskander/fieldscale/releases/download/v0.4.1/SHA256SUMS.txt) · [Validation](TESTING.md)

**v0.4.1 is an unsigned evaluation build.** Check quantities against the issued documents and obtain independent verification before any bid use. The installer includes the offline runtime and English OCR. You do not need Node or Python to run the installed application.

![Willow Creek fictional drawing with calibrated slab, opening and fixture count](docs/workspace.png)

## Try one revision

1. In the fictional Willow Creek project, open **Quantities**, load the sample quantities and approve all four lines.
2. Return to the drawing, select **Floor slab** and widen the opening from 8 ft to 10 ft. Apply the edit. The net area falls from 1,152 to 1,140 ft².
3. Reopen **Quantities**. **Ready-mix concrete** and **Floor finish** need review. **Base trim** and **Light fixtures** stay approved. Undo restores the original measurements and leaves the two affected approvals on hold.
4. Check the measurements you intend to keep and reapprove the two affected lines. Resolve any outstanding scope or unmapped work before choosing **Export Excel**.

![Reviewed quantities and their source measurements](docs/quantities.png)

**Approved CSV** exports only approved, non-excluded lines, even while other lines await review. For Excel, select **Trade workbook** for linked trade sheets or **Consolidated BOQ** for one list organized by documented specification divisions. Use only the yellow input cells on Takeoff in a separate Excel copy. Keep completed workbooks outside the project.

Maintained by **Ben Iskander** · MIT license · Developed with AI assistance and automated checks.

## What's next

We're working toward faster review of repeated symbols and clearer checks across revised drawing sets. The next milestone depends on independent field trials. Today's build keeps the estimator in control of every approved quantity.

## Run locally

These steps are for the source checkout. On Windows, use Node.js 24, Microsoft Edge and 64-bit CPython 3.13. Check that `python --version` selects that interpreter. The local workbook exporter calls `python` by name. From the project directory run

```sh
npm ci --ignore-scripts
node tools/python-setup.mjs
npm run sample
npm run build
npm run preview
```

Open http://127.0.0.1:48236/ in Edge. Use the fictional sample to explore the workflow. Stop the preview with Ctrl+C before running `npm run verify`. The suite starts its own servers on ports 48236 and 48238.

For a local Windows desktop build, also run

```sh
node node_modules/electron/install.js
npm run windows
```

The Windows x64 packaging step creates an unsigned installer at `.verify/installer/FieldscaleSetup.exe`. See [packaged validation](TESTING.md#packaged-validation-on-windows-x64) for the desktop checks.

## Measure and review

1. Open a PDF or a saved Fieldscale project. Calibrate against an issued dimension, then verify using a separate known dimension. Define a scale region for details with a different scale.
2. Draw length, area, volume or count traces. Finish the trace and review the result. Select a trace to edit vertices, openings or deductions. Use Undo to reverse edits.
3. Open **Quantities** to link reviewed outputs to quantity lines. The sample quantity example provides fictional lines for exploring the workflow. Check units, deductions, consumption, waste and package rounding. Review changes before confirming and approve each applicable line.
4. Save a comparison before revising lines. Choose the trade or BOQ layout for a fresh quantity handoff. The trade layout uses trade classifications, while BOQ requires documented divisions. Resolve outstanding review and unmapped work before final export.

For repeated symbols, use Find symbols to select a template and page range. Inspect every proposed match and add misses before committing. Similar symbols can represent different work. Scope review links native text or local English OCR to a source region for manual confirmation. OCR can miss text and conflicts.

## Files and privacy

Save a private .fieldscale project and retain the original PDF separately. Project archives contain the drawing and review data. Recovery uses local profile storage, with automatic checkpoints and named backups. Restoring creates a separate copy. Clearing profile data can remove checkpoints. Browser and desktop profiles are separate.

Exports are generated from the current project state. Keep exported files and backups in protected local storage. Avoid concurrent writers and synchronized folders when saving desktop files. A crash may leave a temporary sibling file.

Optional local ranking is experimental. It uses reviewed examples to order suggestions and cannot approve or omit quantities. The baseline remains the default. Resetting learned data preserves project review history. Validate all work against the issued documents.

Measurement and symbol modules were adapted from Ben Iskander's Plan Review under MIT. See [PLAN-REVIEW-LICENSE.txt](PLAN-REVIEW-LICENSE.txt).

### Existing local projects

Open an earlier project as a separate copy. Compare the retained geometry, assumptions, exclusions and overrides with the original. In **Quantities → Scope & issue**, clear **Outstanding scope or conflicts** only after resolving the listed questions. Choose **Save scope**, then review and reapprove the affected lines. Check the specification divisions before exporting a consolidated BOQ. Older financial fields, templates, snapshots, overrides and free-text history remain only in the original file. Keep that original as your historical record. The app does not open or update an estimator's completed workbook. Choose a fresh filename for each handoff.
