import test from "node:test";
import assert from "node:assert/strict";
import { parseLength } from "../src/dimension.ts";

const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-10 * Math.max(1, expected), `${actual} != ${expected}`);

test("parses imperial dimensions and proper fractions", () => {
  for (const text of ["10 ft 6½ in", "10' 6 1/2\"", "10'-6 1/2\"", "10 ft - 6 1/2 in"])
    close(parseLength(text), 126.5 * 0.0254);
  close(parseLength("3/4 in"), 0.75 * 0.0254);
  close(parseLength("1½ ft"), 1.5 * 0.3048);
  close(parseLength("2.5"), 2.5 * 0.3048);
  close(parseLength('6"'), 6 * 0.0254);
});

test("parses metric dimensions and defaults", () => {
  for (const text of ["150 mm", "15 cm", "0.15 m"]) close(parseLength(text), 0.15);
  close(parseLength(".5", "m"), 0.5);
});

test("rejects invalid and ambiguous dimensions", () => {
  for (const text of [
    "",
    "0",
    "-1",
    "NaN",
    "Infinity",
    "1e309 m",
    "1/0 in",
    "5/4 in",
    "1 3/2 ft",
    "10 ft 12 in",
    "10 ft 13 in",
    "2 m 3 cm",
    "2 in 3 ft",
    "10 ft 6",
    "10 6",
    "3 ft junk",
    "2..5 m",
    "1/2/3",
    "1 ft -2 in",
  ])
    assert.throws(() => parseLength(text), text);
});
