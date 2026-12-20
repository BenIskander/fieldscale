import assert from "node:assert/strict";
import { test } from "node:test";
import { pack, unpack } from "../src/archive.ts";
import { seed } from "../src/project.ts";

const original = new TextEncoder().encode("%PDF-1.4\nSynthetic archive source\n%%EOF");
const hash = Buffer.from(await crypto.subtle.digest("SHA-256", original)).toString("hex");
const headerSize = 84;

function sample() {
  const sheet = {
    page: 1,
    width: 1440,
    height: 1000,
    transform: "[1,0,0,-1,0,1000]",
    label: "A-101",
    zones: [],
    items: [],
  };
  const project = {
    version: 1,
    id: "project-1",
    label: "Salle de réunion · 原本",
    hash,
    revision: "Original",
    sheets: { 1: sheet },
    events: ["2025-12-01T00:00:00.000Z · Change"],
  };
  seed(project, sheet);
  return project;
}

function setUint32(bytes, offset, value) {
  new DataView(bytes.buffer, bytes.byteOffset).setUint32(offset, value);
}

function jsonEnd(bytes) {
  return headerSize + new DataView(bytes.buffer, bytes.byteOffset).getUint32(12);
}

// Recompute only the JSON digest so hostile payloads exercise schema validation.
async function replaceJson(bytes, next) {
  const pdf = bytes.subarray(jsonEnd(bytes));
  const body = typeof next === "string" ? new TextEncoder().encode(next) : next;
  const result = new Uint8Array(headerSize + body.length + pdf.length);
  result.set(bytes.subarray(0, headerSize));
  setUint32(result, 12, body.length);
  result.set(new Uint8Array(await crypto.subtle.digest("SHA-256", body)), 20);
  result.set(body, headerSize);
  result.set(pdf, headerSize + body.length);
  return result;
}

test("round-trips PDF bytes, geometry and Unicode without mutating inputs", async () => {
  const project = sample();
  const expected = structuredClone(project);
  const pdf = original.slice();
  const archive = await pack(project, pdf);
  assert.deepEqual(await pack(project, pdf), archive);
  assert.deepEqual(project, expected);
  assert.deepEqual(pdf, original);
  // A Node Buffer subarray also exercises nonzero archive byte offsets.
  const padded = Buffer.alloc(archive.length + 12);
  padded.set(archive, 7);
  const unpacked = await unpack(padded.subarray(7, 7 + archive.length));
  assert.deepEqual(unpacked.project, expected);
  assert.deepEqual(unpacked.pdf, original);
  unpacked.pdf[0] = 0;
  assert.equal(padded[7 + jsonEnd(archive)], original[0]);
  assert.deepEqual(await unpack(archive), { project: expected, pdf: original });
});

test("rejects incompatible versions, oversized lengths, truncation and trailing bytes", async () => {
  const archive = await pack(sample(), original);
  const incompatible = archive.slice();
  setUint32(incompatible, 8, 2);
  await assert.rejects(unpack(incompatible), /Unsupported Fieldscale archive format/);
  const oversized = archive.slice();
  setUint32(oversized, 12, 16 * 1024 * 1024 + 1);
  await assert.rejects(unpack(oversized), /oversized payload lengths/);
  setUint32(oversized, 12, jsonEnd(archive) - headerSize);
  setUint32(oversized, 16, 256 * 1024 * 1024 + 1);
  await assert.rejects(unpack(oversized), /oversized payload lengths/);
  await assert.rejects(unpack(archive.subarray(0, 83)), /truncated/);
  await assert.rejects(unpack(archive.subarray(0, -1)), /truncated/);
  const overlong = new Uint8Array(archive.length + 1);
  overlong.set(archive);
  await assert.rejects(unpack(overlong), /trailing data/);
});

test("rejects corruption in each payload and changed original PDF bytes with identical project label", async () => {
  const project = sample();
  const archive = await pack(project, original);
  const damagedJson = archive.slice();
  damagedJson[headerSize] ^= 1;
  await assert.rejects(unpack(damagedJson), /Project JSON checksum failed/);
  const changedPdf = original.slice();
  changedPdf[changedPdf.length - 1] ^= 1;
  const damagedPdf = archive.slice();
  damagedPdf.set(changedPdf, jsonEnd(archive));
  await assert.rejects(unpack(damagedPdf), /Embedded PDF checksum failed/);
  const changedDigest = new Uint8Array(await crypto.subtle.digest("SHA-256", changedPdf));
  damagedPdf.set(changedDigest, 52);
  await assert.rejects(unpack(damagedPdf), /does not match the project source fingerprint/);
  await assert.rejects(pack(project, changedPdf), /does not match the project source fingerprint/);
  await assert.rejects(pack(project, new Uint8Array([0, 1, 2])), /not a PDF/);
});

test("validates typed project fields, evidence and UTF-8 independently of archive checksums", async () => {
  const project = sample();
  const archive = await pack(project, original);
  const invalidUnit = structuredClone(project);
  invalidUnit.sheets[1].items[0].unit = "yards";
  await assert.rejects(pack(invalidUnit, original), /trace\.unit/);
  await assert.rejects(unpack(await replaceJson(archive, JSON.stringify(invalidUnit))), /trace\.unit/);
  const invalidPoint = structuredClone(project);
  invalidPoint.sheets[1].items[0].points[0].x = "180";
  await assert.rejects(unpack(await replaceJson(archive, JSON.stringify(invalidPoint))), /trace\.points/);
  const invalidEvidence = structuredClone(project);
  invalidEvidence.sheets[1].scale.source = "another revision";
  await assert.rejects(pack(invalidEvidence, original), /stale calibration evidence/);
  await assert.rejects(unpack(await replaceJson(archive, "{")), /invalid UTF-8 or JSON/);
  await assert.rejects(unpack(await replaceJson(archive, Uint8Array.of(0xc0))), /invalid UTF-8 or JSON/);
  await assert.rejects(
    unpack(await replaceJson(archive, JSON.stringify({ ...project, version: 2 }))),
    /unsupported project schema/,
  );
});
