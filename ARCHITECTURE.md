# Architecture

## Local project and measurement

PDF.js renders the source locally. Measurements use upright cropped PDF coordinates, independent of zoom, pan and display rotation. A project records the source fingerprint, revision, sheet registration, scale evidence, traces and events. Separate reference dimensions verify calibration. Surface outputs distinguish net area and boundary lengths.

## Quantity handoff

Quantity lines link directly to trace outputs. Adjustments apply deductions, consumption and waste, followed by unit conversion and package rounding as applicable. Labor and equipment use hours. Overrides retain the prior quantity, author, reason, unit and time.

Edits are validated on a detached project state. Approval stamps bind line inputs to source geometry and calibration. Changes invalidate affected approvals. Undo and redo cannot grant new approvals. Comparisons retain prior quantity snapshots. Exports are freshly calculated from the current state and include source references and review status.

Revision review registers corresponding points and requires a decision for each prior trace. Retracing and retirement remain explicit review actions. Imported geometry and transferred lines require review.

## Storage and recovery

The versioned archive contains JSON and the original PDF with SHA-256 integrity checks. Checksums detect corruption and do not establish authorship. Recovery uses transactional IndexedDB checkpoints and restores into a separate project. Keep a portable copy outside the profile.

The desktop file bridge writes a verified temporary file beside the destination. A project save can replace an existing `.fieldscale` file after checking it for changes. An external writer can still change it after the final check. Excel and CSV exports use a hard link to create a new file, so they require a fresh filename on a filesystem that supports hard links. Use local storage and a single writer. Browser and desktop profiles are separate.

## Assisted review

Symbol matching runs in bounded tiles and reconciles overlapping candidates. Reviewers accept, exclude or add locations. Canceled searches do not commit results. Native text and bundled English OCR provide cited scope suggestions. They cannot infer missing instructions or reliably resolve cross-sheet conflicts.

Optional local ranking uses reviewed examples to order candidates. It never filters candidates or approves quantities. Held-out evaluation has not established an improvement over the baseline. Field validation remains necessary.
