# Fieldscale development record

## v0.4.1 · Quantity handoff

The latest validation target is the local-first Windows application. Read AGENTS.md, ROADMAP.md and TESTING.md before resuming. The public tree contains synthetic drawings only. Earlier private development branches and diagnostics are outside this source snapshot.

- Requalified manual measurement and recovery after a locked installation. The earlier manual, linked quantity, reviewed search and cited OCR milestones are retained in CHANGELOG.md.
- Replaced the former financial workflow with quantity approval and fresh offline spreadsheets. Edited sources and changed assumptions invalidate affected approvals. Prior archives are opened as separate review copies.
- Verified an opening edit through UI, undo, redo, reapproval, archive reopen, quantity-only CSV and both Excel layouts. 97 Node tests, four storage tests, four Python workbook tests and 19 browser workflows passed. Type checks, lint and production build passed.
- Independent review found an extension matching bug in desktop saves. Exports now exclusively create a new file, with tests for existing destinations and creation races. A missing-server failure during a focused fallback test was reproduced and resolved by running both configured servers. Independent XML validation caught inconsistent representation of styled blanks. The writer now leaves those cells empty.
- Three scoped workers covered manual regressions, workbook readback, independent code review, editor migration, desktop regressions, packaging and documentation. The lead integrated their work and independently reran the suite.
- Windows application and guest tests used synthetic fixtures. The installer is unsigned. Consult TESTING.md for the measurement protocol, limitations and timings.

## Next evidence needed

Retain the default matcher. The local ranker did not meet promotion criteria. Do not call this production-ready. Validate both layouts in desktop Excel with blank, purpose-made test records and review the current grouping and source references with estimators. Follow docs/FIELD_PROTOCOL.md for independent, consented blind annotations across five or more unseen families with at least 200 installed symbols. Human timing trials and independent field accuracy remain open. Keep all such evidence outside Git.
