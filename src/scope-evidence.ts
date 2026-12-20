import type { Region } from "./symbol-types.ts";
import type { Project } from "./project.ts";
export type Note = { text: string; box: Region; source: "OCR" | "PDF"; page: number; confidence?: number };
export type Citation = Note & { hash: string; revision: string; sheet: string; id: string };
export type ScopeDecision = {
  citation: Citation;
  status: "dismissed" | "traced" | "retired";
  trace?: string;
  reason?: string;
};
const negative =
  /\b(NOT|NEVER|EXCLUD(?:E|ED|ES|ING)|EXCLUSION[S]?|EXCEPT(?:ION|IONS)?|OMIT(?:TED)?|NO|N[./]?I[./]?C|BY\s+OTHERS|WITHOUT|UNLESS|EXISTING\s+TO\s+REMAIN)\b/i;
const superseded = /\b(SUPERSEDED|SUPERSEDES|OBSOLETE|VOID|DELETED|CANCELL?ED)\b/i;
const identifiers = (s: string) => s.toUpperCase().match(/\b[A-Z]{1,5}-\d{2,5}[A-Z]?\b/g) ?? [];
export function analyze(notes: Note[]) {
  const tags = new Map<string, Set<string>>();
  for (const n of notes) {
    for (const t of identifiers(n.text)) {
      const entries = tags.get(t) ?? new Set();
      entries.add(n.text.toUpperCase());
      tags.set(t, entries);
    }
  }
  return notes.map((n) => {
    const flags: string[] = [];
    if (n.source === "OCR") flags.push("OCR · verify text");
    if ((n.confidence ?? 100) < 85) flags.push("Uncertain");
    if (negative.test(n.text)) flags.push("Negation or exception");
    if (superseded.test(n.text)) flags.push("Superseded");
    if (/\bSCHEDULE\b/i.test(n.text)) flags.push("Schedule");
    const conflict = identifiers(n.text).some((t) => (tags.get(t)?.size ?? 0) > 1);
    if (conflict) flags.push("Possible conflict");
    return { note: n, flags, conflict, blocked: negative.test(n.text) || superseded.test(n.text) };
  });
}
export function cite(p: Project, n: Note): Citation {
  const sheet = p.sheets[n.page];
  return {
    ...n,
    hash: p.hash,
    revision: p.revision,
    sheet: sheet.label,
    id: JSON.stringify([p.hash, p.revision, n.page, n.source, n.box, n.text]),
  };
}
export function checkCitations(p: Project) {
  if (p.scope !== undefined && !Array.isArray(p.scope)) throw Error("Invalid scope review.");
  for (const item of p.scope ?? []) {
    const c = item.citation;
    const s = p.sheets[c.page];
    const b = c.box;
    if (
      item.status === "traced"
        ? !item.trace || !s?.items.some((t) => t.id === item.trace)
        : item.trace !== undefined
    )
      throw Error("Invalid scope citation trace.");
    if (item.reason !== undefined && typeof item.reason !== "string")
      throw Error("Invalid scope resolution.");
    if (
      c.confidence !== undefined &&
      (!Number.isFinite(c.confidence) || c.confidence < 0 || c.confidence > 100)
    )
      throw Error("Invalid OCR confidence.");
    if (
      !s ||
      s.label !== c.sheet ||
      c.hash !== p.hash ||
      !c.revision.trim() ||
      !c.text.trim() ||
      !c.sheet.trim() ||
      !["PDF", "OCR"].includes(c.source) ||
      !["traced", "dismissed", "retired"].includes(item.status) ||
      c.id !== JSON.stringify([c.hash, c.revision, c.page, c.source, c.box, c.text]) ||
      ![b.x, b.y, b.width, b.height].every(Number.isFinite) ||
      b.width <= 0 ||
      b.height <= 0 ||
      b.x < 0 ||
      b.y < 0 ||
      b.x + b.width > s.width + 0.01 ||
      b.y + b.height > s.height + 0.01
    )
      throw Error("Invalid scope citation.");
  }
}
