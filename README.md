# Fieldscale

**Measure construction drawings, review scope and hand off verified quantities to Excel.** Fieldscale runs locally on Windows. Your drawings stay on your device.

[Download Windows x64](https://github.com/BenIskander/fieldscale/releases/download/v0.4.1/Fieldscale-0.4.1-Windows-x64.exe) · [Release notes](https://github.com/BenIskander/fieldscale/releases/tag/v0.4.1) · [Validation](TESTING.md)

**v0.4.1 is an unsigned evaluation build.** Check quantities against the issued documents and obtain independent verification before any bid use. The installer includes the offline runtime and English OCR. You do not need Node or Python to run the installed application.

![Willow Creek fictional drawing with calibrated slab, opening and fixture count](docs/workspace.png)

## Try one revision

In the fictional Willow Creek project, open **Quantities**, load the sample quantities and approve all four lines. Return to the drawing and select **Floor slab**. Widen the opening from 8 ft to 10 ft and apply the change. Only concrete and flooring need review again. The opening does not change the outer trim or installed fixture count. Undo restores the original quantities while keeping the two affected approvals on hold.

![Reviewed quantities and their source measurements](docs/quantities.png)

Select **Trade workbook** for linked trade sheets or **Consolidated BOQ** for one list organized by documented specification divisions. Use only the yellow input cells on Takeoff in a separate Excel copy. Keep completed workbooks outside the project.

Maintained by **Ben Iskander** · MIT license · Developed with AI assistance and automated checks.

## What's next

We're working toward faster review of repeated symbols and clearer checks across revised drawing sets. The next milestone depends on independent field trials. Today's build keeps the estimator in control of every approved quantity.

## Run locally

The reference environment is Windows with Node 24, Microsoft Edge and Python 3.13. From the project directory run

```sh
npm ci --ignore-scripts
node tools/python-setup.mjs
npm run sample
npm run build
npm run preview
```

Open http://127.0.0.1:48236/ in Edge. Use the fictional sample to explore the workflow. Run `npm run verify` for the automated validation suite with its required ports available.

For a local Windows desktop build, also run

```sh
node node_modules/electron/install.js
npm run windows
```

Desktop packaging may require additional build dependencies. Availability and signing of an installer are not guaranteed.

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

Open an earlier project as a separate copy. Check the retained geometry, reconcile earlier assumptions and exclusions, then reapprove the quantities. Older financial fields, templates, snapshots, overrides and free-text history remain only in the original file. Keep that original as your historical record. The app does not open or update an estimator's completed workbook. Choose a fresh filename for each handoff.
