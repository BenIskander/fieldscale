import { getDocument } from "pdfjs-dist";
import type { Project } from "./project.ts";
import { ledger } from "./estimate.ts";

export async function verifySheets(project: Project, pdf: Uint8Array) {
  ledger(project);
  const load = getDocument({ data: new Uint8Array(pdf) });
  try {
    const doc = await load.promise;
    for (const s of Object.values(project.sheets)) {
      if (s.page > doc.numPages) throw Error("Missing source sheet.");
      const page = await doc.getPage(s.page);
      const v = page.getViewport({ scale: 1 });
      if (
        s.width !== v.width ||
        s.height !== v.height ||
        s.transform !== JSON.stringify([page.view, page.rotate, page.userUnit])
      )
        throw Error("Sheet registration changed. Review source.");
    }
  } finally {
    await load.destroy();
  }
}
