import { binding, scaleFor, verification, validate, type Project } from "./project.ts";
import { transformedTrace, type Registration } from "./registration.ts";
import { ledger, emptyBook } from "./estimate.ts";
import type { Session } from "./session.ts";

import type { Decision, Review } from "./review.ts";
export function transfer(
  app: Session,
  old: Project,
  oldPage: number,
  newID: string,
  matrix: Registration,
  choices: Record<string, Decision>,
) {
  validate(old, true);
  ledger(old);
  const target = app.project;
  const original = old.sheets[oldPage];
  const revision = newID.trim();
  if (
    !revision ||
    revision === old.revision ||
    target.hash === old.hash ||
    !original?.items.length ||
    (target.revision !== "Original" && target.revision !== revision)
  )
    throw Error("Select distinct source drawings and revision IDs.");
  if (!matrix.pass || !(matrix.error >= 0 && matrix.error <= 2)) throw Error("Registration failed.");
  const decisions = original.items.map((t) => t.name + " → " + choices[t.id]).join(", ");
  app.change(
    "Revision " +
      old.revision +
      " / " +
      original.label +
      " → " +
      revision +
      " / " +
      app.sheet.label +
      " · " +
      decisions,
    (s, p) => {
      p.revision = revision;
      for (const sheet of Object.values(p.sheets)) {
        if (sheet.scale) sheet.scale.source = binding(p, sheet);
        for (const z of sheet.zones) z.scale.source = binding(p, sheet, z.id);
      }
      for (const item of original.items) {
        const choice = choices[item.id];
        if (!["retain", "retire", "retrace"].includes(choice)) throw Error("Review every measurement.");
        if (p.reviews?.some((r) => r.source === old.hash && r.oldPage === oldPage && r.trace === item.id))
          throw Error("Measurement already reviewed.");
        const review: Review = {
          source: old.hash,
          page: s.page,
          oldPage,
          revision: old.revision,
          trace: item.id,
          name: item.name,
          kind: item.kind,
          choice,
          matrix,
        };
        p.reviews ??= [];
        p.reviews.push(review);
        if (choice !== "retain") continue;
        const t = transformedTrace(item, matrix);
        const scale = scaleFor(s, t.points[0]);
        if (!scale || !verification(scale)?.pass)
          throw Error("Calibrate and verify the revised drawing first.");
        t.id = crypto.randomUUID();
        review.replacement = t.id;
        s.items.push(t);
        for (const l of old.book?.lines ?? []) {
          if (l.trace !== item.id) continue;
          const next = structuredClone(l);
          next.id = crypto.randomUUID();
          next.trace = t.id;
          next.sheetRef = "";
          next.revisionRef = "";
          next.detail = "";
          next.sourceRow = "";
          delete next.approval;
          delete next.override;
          p.book ??= emptyBook();
          p.book.lines.push(next);
        }
      }
    },
  );
}
