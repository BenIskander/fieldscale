import {guardData} from "./quantity-safety.ts";
import { verifySheets } from "./verify-sheets.ts";
import { reconcile } from "./estimate.ts";
import { Recovery } from "./recovery.ts";
import { validate, type Project, type Sheet } from "./project.ts";
import type { Viewer } from "./viewer.ts";
export const recovery = new Recovery();
const stamp = () => new Date().toISOString();
export const fingerprint = async (bytes: Uint8Array) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes))), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
export class Session {
  project!: Project;
  bytes!: Uint8Array;
  dirty = false;
  undo: Project[] = [];
  redo: Project[] = [];
  private timer = 0;
  private deadline = 0;
  private generation = 0;
  constructor(
    public viewer: Viewer,
    public status: (text: string) => void,
  ) {}
  get sheet() {
    return this.project.sheets[this.viewer.page];
  }
  async open(bytes: Uint8Array, label: string, restored?: Project) {
    if (this.dirty) await this.save();
    const hash = await fingerprint(bytes);
    if (restored) {
      validate(restored, true);
      await verifySheets(restored, bytes);
      if (restored.hash !== hash) throw Error("The original PDF has changed.");
    } else if (this.project?.hash === hash) throw Error("This PDF is already open.");
    const next: Project = restored
      ? { ...restored, label: restored.label + " · Copy", id: crypto.randomUUID() }
      : { version: 1, id: crypto.randomUUID(), hash, label, revision: "Original", events: [], sheets: {} };
    await recovery.claim(next.id);
    await this.viewer.open(bytes);
    this.project = next;
    this.bytes = bytes;
    this.undo = [];
    this.redo = [];
    this.generation++;
    await this.prepare();
    this.status("Local session");
  }
  async prepare() {
    const v = this.viewer;
    if (!this.sheet)
      this.project.sheets[v.page] = {
        page: v.page,
        width: v.width,
        height: v.height,
        transform: v.transform,
        label: await v.sheetLabel(),
        zones: [],
        items: [],
      };
    if (
      this.sheet.transform !== v.transform ||
      this.sheet.width !== v.width ||
      this.sheet.height !== v.height
    )
      throw Error("Sheet registration changed. Review source.");
  }
  change(label: string, fn: (s: Sheet, p: Project) => void) {
    guardData(label);
    const next = structuredClone(this.project);
    fn(next.sheets[this.viewer.page], next);
    validate(next, true);
    const changes = reconcile(this.project, next);
    if (
      changes.length &&
      !confirm("Review affected lines before applying these changes.\n" + changes.join("\n"))
    )
      throw Error("Edit canceled.");
    this.undo.push(this.project);
    if (this.undo.length > 50) this.undo.shift();
    this.redo = [];
    this.install(next, label);
  }
  history(back: boolean) {
    const previous = (back ? this.undo : this.redo).pop();
    if (!previous) return;
    (back ? this.redo : this.undo).push(this.project);
    for (const [page, sheet] of Object.entries(this.project.sheets)) {
      if (!previous.sheets[Number(page)])
        previous.sheets[Number(page)] = { ...sheet, items: [], zones: [], scale: undefined };
    }
    reconcile(this.project, previous, true);
    this.install({ ...previous, events: this.project.events }, back ? "Undo" : "Redo");
  }
  private install(next: Project, label: string) {
    next.events = [...next.events, stamp() + " · " + label];
    this.project = next;
    this.dirty = true;
    this.generation++;
    this.status("Unsaved");
    clearTimeout(this.timer);
    const flush = () => this.save().catch(() => this.status("Save failed · retry backup"));
    this.timer = window.setTimeout(flush, 5000);
    this.deadline ||= window.setTimeout(flush, 30000);
  }
  async save(named = false) {
    clearTimeout(this.timer);
    clearTimeout(this.deadline);
    this.deadline = 0;
    const { project: p, generation } = this;
    const count = Object.values(p.sheets).reduce((n, s) => n + s.items.length, 0);
    try {
      guardData(p);
      await recovery.save(
        p.id,
        p.label,
        count + " traces · " + (p.events.at(-1)?.slice(27) ?? "Initial state"),
        JSON.stringify(p),
        this.bytes,
        named,
      );
    } catch (error) {
      if (this.dirty && generation === this.generation) {
        this.status("Save failed · retry scheduled");
        this.deadline = window.setTimeout(() => {
          void this.save().catch(() => {});
        }, 30000);
      }
      throw error;
    }
    if (generation !== this.generation) return;
    this.dirty = false;
    this.status((named ? "Backup · " : "Saved · ") + new Date().toLocaleTimeString());
  }
}
