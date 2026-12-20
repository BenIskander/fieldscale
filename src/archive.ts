import {restoreQuantities} from "./quantity-safety.ts";
import { ledger } from "./estimate.ts";
import { type Project, validate } from "./project.ts";

// Format 1, all integers unsigned big-endian: 8-byte magic, u32 version,
// u32 JSON length, u32 PDF length, 32-byte JSON SHA-256, 32-byte PDF SHA-256,
// UTF-8 project JSON, then the original PDF bytes. No trailing data.
// Project numbers use JSON's round-trip representation of JavaScript numbers.
// Decimal amounts represented as strings are retained without conversion.
const magic = new TextEncoder().encode("FIELDSCL");
const formatVersion = 1;
const jsonDigestOffset = 20;
const pdfDigestOffset = 52;
const headerSize = 84;
const maxJsonBytes = 16 * 1024 * 1024;
const maxPdfBytes = 256 * 1024 * 1024;

type Fields = Record<string, unknown>;
type Check = (value: unknown) => boolean;

function record(value: unknown): value is Fields {
  if (!value || typeof value !== "object") return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function fields(value: unknown, shape: Record<string, Check>, name: string): Fields {
  if (!record(value)) throw new Error(`Invalid project ${name}.`);
  for (const [key, check] of Object.entries(shape)) {
    if (!check(value[key])) throw new Error(`Invalid project ${name}.${key}.`);
  }
  return value;
}

const string = (value: unknown) => typeof value === "string";
const text = (value: unknown) => typeof value === "string" && value.trim().length > 0;
const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value);
const nonnegative = (value: unknown) => finite(value) && (value as number) >= 0;
const unit = (value: unknown) => value === "ft" || value === "m";
const choice =
  (...allowed: string[]): Check =>
  (value) =>
    typeof value === "string" && allowed.includes(value);
const optional =
  (check: Check): Check =>
  (value) =>
    value === undefined || check(value);
const list =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) && Array.from(value).every(check);
const point = (value: unknown) => record(value) && finite(value.x) && finite(value.y);
const points = list(point);
const referencePoints = (value: unknown) => Array.isArray(value) && value.length === 2 && points(value);
const hashText = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const version = (value: unknown) => value === 1;

function reference(value: unknown) {
  fields(value, { points: referencePoints, text, unit }, "scale reference");
}

function scale(value: unknown) {
  const evidence = fields(
    value,
    {
      version,
      source: text,
      name: text,
      ratio: finite,
      knownMetres: finite,
      reference: referencePoints,
      primary: record,
      check: optional(record),
      tolerance: finite,
    },
    "scale",
  );
  reference(evidence.primary);
  if (evidence.check !== undefined) reference(evidence.check);
}

function assertProject(value: unknown): asserts value is Project {
  if (!record(value) || value.version !== 1) throw new Error("Invalid or unsupported project schema.");
  const project = fields(
    value,
    {
      id: text,
      label: text,
      hash: hashText,
      revision: text,
      sheets: record,
      events: list(string),
    },
    "document",
  );
  for (const sheet of Object.values(project.sheets as Fields)) {
    const entry = fields(
      sheet,
      {
        page: Number.isSafeInteger,
        width: finite,
        height: finite,
        transform: text,
        label: text,
        scale: optional(record),
        zones: list(record),
        items: list(record),
      },
      "sheet",
    );
    if (entry.scale !== undefined) scale(entry.scale);
    for (const zone of entry.zones as Fields[]) {
      fields(zone, { id: text, name: text, a: point, b: point, scale: record }, "region");
      scale(zone.scale);
    }
    for (const trace of entry.items as Fields[]) {
      fields(
        trace,
        {
          id: text,
          name: text,
          kind: choice("polyline", "count", "area", "volume", "perimeter"),
          unit,
          boundary: optional(choice("outer", "inner", "total")),
          points,
          holes: list(points),
          depth: nonnegative,
          doors: nonnegative,
          material: string,
          reason: optional(string),
        },
        "trace",
      );
    }
  }
  validate(value as Project, true);
  ledger(value as Project);
}

function sizes(json: number, pdf: number) {
  if (json < 1 || json > maxJsonBytes || pdf < 1 || pdf > maxPdfBytes) {
    throw new Error("Project archive has invalid or oversized payload lengths (16 MiB JSON, 256 MiB PDF).");
  }
}

function checkPdf(pdf: Uint8Array) {
  const prefix = new TextDecoder().decode(pdf.subarray(0, 1024));
  if (!prefix.includes("%PDF-")) throw new Error("Project source is not a PDF.");
}

function equal(a: Uint8Array, b: Uint8Array) {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

async function digest(bytes: Uint8Array<ArrayBuffer>) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

function verifySource(project: Project, pdfDigest: Uint8Array) {
  const fingerprint = Array.from(pdfDigest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (project.hash !== fingerprint)
    throw new Error("Embedded PDF does not match the project source fingerprint.");
}

function parseProject(json: Uint8Array): Project {
  let project: unknown;
  try {
    project = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json));
  } catch {
    throw new Error("Project archive contains invalid UTF-8 or JSON.");
  }
  const restored=restoreQuantities(project);
  assertProject(restored);
  return restored;
}

export async function pack(project: Project, pdf: Uint8Array): Promise<Uint8Array> {
  assertProject(project);
  checkPdf(pdf);
  const json = new TextEncoder().encode(JSON.stringify(project));
  sizes(json.length, pdf.length);
  // Validate the persisted snapshot too, since JSON serialization can normalize values.
  const snapshot = parseProject(json);
  const archive = new Uint8Array(headerSize + json.length + pdf.length);
  const header = new DataView(archive.buffer);
  archive.set(magic);
  header.setUint32(8, formatVersion);
  header.setUint32(12, json.length);
  header.setUint32(16, pdf.length);
  archive.set(json, headerSize);
  archive.set(pdf, headerSize + json.length);
  const [jsonDigest, pdfDigest] = await Promise.all([
    digest(json),
    digest(archive.subarray(headerSize + json.length)),
  ]);
  verifySource(snapshot, pdfDigest);
  archive.set(jsonDigest, jsonDigestOffset);
  archive.set(pdfDigest, pdfDigestOffset);
  return archive;
}

export async function unpack(bytes: Uint8Array): Promise<{ project: Project; pdf: Uint8Array }> {
  if (bytes.length < headerSize || !equal(magic, bytes.subarray(0, magic.length))) {
    throw new Error("Invalid or truncated Fieldscale project archive.");
  }
  const header = new DataView(bytes.buffer, bytes.byteOffset, headerSize);
  if (header.getUint32(8) !== formatVersion)
    throw new Error("Unsupported Fieldscale archive format version.");
  const jsonLength = header.getUint32(12);
  const pdfLength = header.getUint32(16);
  sizes(jsonLength, pdfLength);
  const pdfStart = headerSize + jsonLength;
  if (bytes.length !== pdfStart + pdfLength)
    throw new Error("Project archive is truncated or contains trailing data.");
  const expectedDigests = new Uint8Array(bytes.subarray(jsonDigestOffset, headerSize));
  const json = new Uint8Array(bytes.subarray(headerSize, pdfStart));
  const pdf = new Uint8Array(bytes.subarray(pdfStart));
  const [jsonDigest, pdfDigest] = await Promise.all([digest(json), digest(pdf)]);
  if (!equal(jsonDigest, expectedDigests.subarray(0, 32))) throw new Error("Project JSON checksum failed.");
  if (!equal(pdfDigest, expectedDigests.subarray(32))) throw new Error("Embedded PDF checksum failed.");
  checkPdf(pdf);
  const project = parseProject(json);
  verifySource(project, pdfDigest);
  return { project, pdf };
}
