import assert from "node:assert/strict";
import test from "node:test";
import { adjust } from "../src/quantity.ts";

const spec = (overrides = {}) => ({
  waste: "0", consumption: "1", pack: "", outputUnit: "SF", deduction: "0",
  component: "material", ...overrides,
});
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8 * Math.max(1, Math.abs(b)), `${a} != ${b}`);

test("benchmark quantities reflect waste and unit conversion", () => {
  for (const [volume, area] of [[576, 1152], [570, 1140]]) {
    close(adjust(volume, "volume", "ft", spec({ waste: "5", outputUnit: "CY" })).quantity, volume * 1.05 / 27);
    close(adjust(area, "area", "ft", spec({ waste: "10" })).quantity, area * 1.1);
  }
  close(adjust(134, "trim", "ft", spec({ outputUnit: "LF" })).quantity, 134);
  close(adjust(12, "count", "ft", spec({ outputUnit: "EA" })).quantity, 12);
});

test("whole packs round up after waste and consumption", () => {
  const pack = spec({ pack: "10" });
  const a = adjust(20, "area", "ft", pack), b = adjust(20.01, "area", "ft", pack);
  close(a.quantity, 20);
  close(b.quantity, 20.01);
  assert.equal(a.packs, 2);
  assert.equal(b.packs, 3);
  close(a.purchased, 20);
  close(b.purchased, 30);
  const c = adjust(20, "area", "ft", { ...pack, waste: "10", consumption: "1.1" });
  close(c.quantity, 24.2);
  assert.equal(c.packs, 3);
  close(c.purchased, 30);
});

test("deductions precede waste and metric conversion is accurate", () => {
  close(adjust(20, "area", "m", spec({ waste: "10", deduction: "5", outputUnit: "m²" })).quantity, 16.5);
  close(adjust(20, "area", "ft", spec({ outputUnit: "m²" })).quantity, 1.8580608);
});

test("labor uses explicit hours and rejects implicit waste", () => {
  const labor = spec({ consumption: "0.5", outputUnit: "HR", component: "labor" });
  close(adjust(10, "area", "ft", labor).quantity, 5);
  assert.throws(() => adjust(10, "area", "ft", { ...labor, waste: "5" }));
});

test("rejects incompatible dimensions and invalid inputs", () => {
  for (const overrides of [
    { outputUnit: "CY" }, { outputUnit: "LF" }, { outputUnit: "m³" },
    { waste: "-1" }, { consumption: "0" }, { pack: "0" }, { deduction: "21" },
    { consumption: "Infinity" },
  ]) assert.throws(() => adjust(20, "area", "ft", spec(overrides)));
  assert.throws(() => adjust(-1, "area", "ft", spec()));
  assert.throws(() => adjust(NaN, "area", "ft", spec()));
});
