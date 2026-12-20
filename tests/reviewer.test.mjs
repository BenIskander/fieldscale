import assert from "node:assert/strict";
import { test } from "node:test";
import { pack, unpack } from "../src/archive.ts";
import { approve, emptyBook, handoff, ledger, makeLine } from "../src/estimate.ts";
import { trace } from "../src/project.ts";

const pdf = new TextEncoder().encode("%PDF-1.4\nSynthetic source\n%%EOF");
const hash = Buffer.from(await crypto.subtle.digest("SHA-256", pdf)).toString("hex");
function fixture() {
  const lights = trace("count", "Fixtures", Array.from({ length: 12 }, (_, i) => ({ x: 10 + i * 5, y: 10 })));
  const sheet = { page: 1, label: "A-101", width: 1440, height: 1000, transform: "upright", zones: [], items: [lights] };
  const project = { version: 1, id: "p", label: "Fiction", revision: "Original", hash, sheets: { 1: sheet }, events: [], book: emptyBook() };
  project.book.lines.push(makeLine(lights, "count"));
  return project;
}
async function replaceJson(archive, project) {
  const json = new TextEncoder().encode(JSON.stringify(project));
  const size = new DataView(archive.buffer, archive.byteOffset).getUint32(12);
  const result = new Uint8Array(84 + json.length + archive.length - 84 - size);
  result.set(archive.subarray(0, 84));
  new DataView(result.buffer).setUint32(12, json.length);
  result.set(new Uint8Array(await crypto.subtle.digest("SHA-256", json)), 20);
  result.set(json, 84);
  result.set(archive.subarray(84 + size), 84 + json.length);
  return result;
}
test("archive rejects malformed estimate extensions even when checksums verify", async () => {
  const project = fixture();
  const valid = await pack(project, pdf);
  project.book.lines = { length: 0 };
  await assert.rejects(unpack(await replaceJson(valid, project)), /quantity|book|lines/i);
  await assert.rejects(pack(project, pdf), /quantity|book|lines/i);
});
test("quantity handoff requires approval and documented BOQ division", () => {
  const project = fixture();
  const line = project.book.lines[0];
  assert.throws(() => handoff(project, "trade"));
  approve(project, line.id);
  assert.equal(ledger(project).entries[0].purchased, 12);
  assert.equal(handoff(project, "trade").items[0].quantity, 12);
  line.division = "";
  delete line.approval;
  approve(project, line.id);
  assert.throws(() => handoff(project, "boq"));
  line.division = "26";
  delete line.approval;
  approve(project, line.id);
  assert.equal(handoff(project, "boq").items[0].division, "26");
});
test("invalid quantity settings fail closed", () => {
  const project = fixture();
  project.book.lines[0].consumption = "Infinity";
  assert.throws(() => ledger(project));
});
