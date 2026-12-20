import { Decimal } from "decimal.js";
export type Basis = "area" | "volume" | "trim" | "count" | "length" | "outer" | "inner" | "total";
export type Spec = {
  waste: string;
  consumption: string;
  pack: string;

  outputUnit: string;

  component: "material" | "labor" | "equipment";
  deduction: string;
};
const D = Decimal.clone({ precision: 80, rounding: Decimal.ROUND_HALF_UP });
const factors: Record<string, [number, string]> = {
  LF: [1, "0.3048"],
  m: [1, "1"],
  SF: [2, "0.09290304"],
  "m²": [2, "1"],
  CY: [3, "0.764554857984"],
  CF: [3, "0.028316846592"],
  "m³": [3, "1"],
  EA: [0, "1"],
};
export function unitFor(basis: Basis, unit: "ft" | "m") {
  if (basis === "count") return "EA";
  if (basis === "area") return unit === "ft" ? "SF" : "m²";
  if (basis === "volume") return unit === "ft" ? "CF" : "m³";
  return unit === "ft" ? "LF" : "m";
}
function decimal(text: string, name: string, positive = false) {
  if (typeof text !== "string" || !/^(?:\d{1,12}(?:\.\d{1,12})?|\.\d{1,12})$/.test(text))
    throw Error("Check " + name + ". Enter a non-negative decimal.");
  const n = new D(text);
  if (positive && n.isZero()) throw Error(name + " must be positive.");
  return n;
}
export function adjust(value: number, basis: Basis, unit: "ft" | "m", spec: Spec) {
  if (!Number.isFinite(value) || value < 0 || value > 1e12) throw Error("Invalid measured quantity.");
  if (
    !["ft", "m"].includes(unit) ||
    !["area", "volume", "count", "trim", "length", "outer", "inner", "total"].includes(basis)
  )
    throw Error("Incompatible measurement.");
  if (!["material", "labor", "equipment"].includes(spec.component)) throw Error("Invalid component.");
  const material = spec.component === "material";
  const source = factors[unitFor(basis, unit)];
  const target = material ? factors[spec.outputUnit] : source;
  if (!target || target[0] !== source[0] || (!material && spec.outputUnit !== "HR"))
    throw Error("Incompatible output unit.");
  const waste = decimal(spec.waste, "waste");
  const deduction = decimal(spec.deduction, "deduction");
  if (!material && (!waste.isZero() || spec.pack !== ""))
    throw Error("Apply waste and packages to material only.");
  // Use the round-trip decimal value. Keep conversion denominators
  // separate through procurement so exact multiples never buy an extra pack.
  const net = new D(value).minus(deduction);
  if (net.isNegative() || (basis === "count" && !net.isInteger()))
    throw Error("Check quantity and deductions.");
  const numerator = net
    .times(decimal(spec.consumption, "consumption", true))
    .times(source[1])
    .times(waste.plus(100));
  const denominator = new D(target[1]).times(100);
  const quantity = numerator.div(denominator);
  const increment = spec.pack ? decimal(spec.pack, "pack size", true) : null;
  if (increment && basis === "count" && !increment.isInteger()) throw Error("Use whole fixture packages.");
  const packs = increment ? numerator.div(denominator.times(increment)).ceil() : new D(0);
  const purchased = increment ? packs.times(increment) : quantity;
  if (purchased.gt(1e12) || packs.gt(1e12)) throw Error("Quantity exceeds supported range.");
  if (material && basis === "count" && !purchased.isInteger())
    throw Error("Specify a package increment for fractional pieces.");
  return { quantity: quantity.toNumber(), purchased: purchased.toNumber(), packs: packs.toNumber() };
}
