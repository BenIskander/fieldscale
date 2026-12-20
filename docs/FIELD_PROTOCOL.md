# Assisted takeoff field evaluation

## Before the trial

- [ ] Obtain permission for local evaluation of at least **five previously unseen project families** with **at least 200 installed symbols** in total. Select a mix of trades, legends, schedules, adjacent fixtures, and empty sheets. Record the eligibility and sampling rules before choosing the evaluation sheets.
- [ ] Reserve whole project families for evaluation. Keep related issue sets, near-duplicate revisions, and copies across trades together. Exclude from the held-out set any family used for training, tuning, practice, or selecting settings. Keep synthetic controls separate from field results.
- [ ] Freeze the project and sheet list, scope, issued revisions, drawing fingerprints, reference annotations, task assignments, hardware, app and model versions, thresholds, and scoring rules before seeing held-out outputs. Record the freeze date and reviewer. If the protocol changes, preserve the original run, document the change and reason, and repeat on a fresh held-out set.
- [ ] Use an approved local folder outside the Git workspace. Keep plans, labels, model data, screenshots, prices, and run records there. Use coded project and reviewer identifiers. Keep any identity key separately. Follow the owner's access and retention terms. Do not commit or upload trial material, including through shared drives or synced folders.

## Create the independent reference

1. Have a qualified annotator review the issued drawings and agreed takeoff scope before seeing any workflow outputs. Mark each in-scope installed target and annotate the non-installed legend and schedule examples, adjacent lookalikes, and empty sheets. Use one box per instance in the same upright sheet coordinates used for scoring.
2. Record the sheet, class, box, inclusion decision, and brief source citation. Flag ambiguity, conflicting notes, and superseded details. Have a second reviewer resolve disputes from the source material under the frozen rules. Keep unresolved cases and the reason in the record, and report how they were treated.
3. Record the reference quantities, units and expected export records. Use the same reference basis in each workflow. A drawing-based reference establishes issued scope. It does not establish what was installed on site.

## Run matched human tasks

1. Compare manual takeoff, baseline template search, and the same search with learned review order. Give operators the same task scope, revisions, and conditions. Use independent copies and keep operators blind to the reference and prior workflow results. Use practice sheets from outside the held-out families.
2. Balance workflow order across reviewers and matched task groups. Use the six possible orders where feasible, and record the actual assignment. Distribute trades and difficulty across orders. Assign different reviewers to the three workflows for the same task where feasible, and have each reviewer use more than one workflow across tasks. Record re-exposure to the same drawing.
3. Start each clock when the operator begins the task from the same starting state. End at explicit confirmation of the corrected result. Include setup, searching and waiting, reviewing, rejecting suggestions, manually adding misses, and confirmation. Record total elapsed and correction time separately. Record interruptions, failed runs, skipped sheets, and departures from the protocol.
4. Save raw suggestions before review and a separate confirmed result. For learned ordering, record whether the model was enabled and its frozen version. If ranking leaves the candidate set unchanged, report identical raw detection results for baseline and learned ordering. Keep all held-out labels, operator corrections, and derived features out of training and threshold selection.

## Score and report

- Match predictions **one-to-one by sheet and class** at bounding-box **IoU ≥ 0.50**. Unmatched predictions, including duplicates, are false positives. Unmatched installed targets are false negatives. Score raw and confirmed results separately.
- Report true positives, false positives, misses, precision, recall, and F1 overall and by project and class. For legend and schedule leakage, report the number of annotated non-installed examples suggested as installed over the number annotated, separately by role and combined. Count duplicate suggestions as false positives even if they correspond to the same non-installed example.
- Report signed and absolute quantity errors, relative quantity error, incorrect units, and export discrepancies against the frozen records. Do not net away offsetting errors across sheets or classes. Report zero-reference cases separately with raw predictions and absolute errors. Use **unavailable** when the denominator is zero, including for relative quantity error or rates on blank sheets.
- Report the number of projects, sheets, targets, reviewers, and completed tasks. Include workflow order, model and settings, hardware, total time, correction time, removals, additions, and any failed or skipped cases. Compare median elapsed time against matched manual tasks and report corrected count errors alongside timing.

| Measure | Provisional target |
| --- | --- |
| Raw precision and recall | At least 95% precision and 90% recall |
| Legend and schedule leakage | At most 1% of annotated non-installed examples suggested as installed |
| Separate reviewed control drawing | Exactly 12 installed fixtures, zero legend or schedule entries, and zero unreviewed additions |
| Human effort | Median assisted elapsed time at least 20% below matched manual work, with no increase in corrected count error |
| Learned-model promotion | At least 2 percentage points higher raw F1 than baseline on the same held-out projects, meets precision, recall, and leakage targets, and has no slower median review or worse corrected counts |

An ordering-only change leaves raw F1 unchanged and falls short of the raw-F1 promotion threshold. Report departures from the protocol and describe findings within the tested projects, trades, and reviewer population. General accuracy, time savings, and bid readiness require broader independent field evidence.

## Blank local record

Copy these tables into the approved local study folder. Leave this repository copy blank.

| Study field | Entry |
| --- | --- |
| Study code, authorization record, and freeze date | |
| Held-out family codes, source revisions and fingerprints, and reference version | |
| Annotators, adjudicator, operator codes, and workflow assignments | |
| App, model, settings, hardware, and matching protocol | |
| Projects, sheets, targets, reviewers, and completed tasks | |

| Project code | Sheet and class | Reference box | Installed, non-installed, or ambiguous | Source citation and adjudication |
| --- | --- | --- | --- | --- |
| | | | | |

| Task code, project, sheet and class | Reviewer and workflow order | Raw TP, FP, FN | Leaked examples and annotated denominator | Removals and added misses | Total and correction time (s) | Confirmed quantity, reference quantity, unit and export discrepancies | Failures, pauses or exceptions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | |
