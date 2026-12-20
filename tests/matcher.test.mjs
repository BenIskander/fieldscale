import test from "node:test";
import assert from "node:assert/strict";
import { match } from "../src/symbol-match.ts";
test("24 × 36 in at 100 ppi exceeds matcher limit. Keep individual buffers bounded", () => {
  const pixels = new Uint8Array(256);
  pixels.fill(255, 0, 45);
  assert.throws(
    () =>
      match(
        { width: 16, height: 16, pixels },
        { width: 2400, height: 3600, pixels: new Uint8Array(8640000) },
        { threshold: 0.85, angles: [0], scales: [1] },
      ),
    /oversized/,
  );
});
