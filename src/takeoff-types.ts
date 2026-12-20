type Point = { x: number; y: number };
export type { Point };
export type Unit = "ft" | "m";
// ratio is real length / paper length, e.g. 48 for 1/4 inch = 1 foot.
export type Scale = { ratio: number; name: string; reference?: [Point, Point]; knownMetres?: number };
export type Zone = { id: string; name: string; a: Point; b: Point; scale: Scale };
export const kinds = [
  "length",
  "polyline",
  "area",
  "perimeter",
  "volume",
  "angle",
  "radius",
  "diameter",
  "count",
  "slope",
] as const;
export type Kind = (typeof kinds)[number];
// Radius uses center then rim, diameter uses opposite ends. Slope uses horizontal plan run plus vertical rise.
// Area & volume support polygon holes. Perimeter closes the polygon. Angle vertex is second.
// Depth (volume) and rise (slope) stored in metres.
export type Item = {
  id: string;
  name: string;
  kind: Kind;
  boundary?: "outer" | "inner" | "total";
  unit: Unit;
  points: Point[];
  holes: Point[][];
  depth: number;
  material: string;
};
export type TakePage = { scale?: Scale; zones: Zone[]; items: Item[] };
export const emptyTakePage = (): TakePage => ({ zones: [], items: [] });
export type Measure = {
  value: number;
  unit: string;
  scale: string;
  detail: string;
  // base is value. Additional applicable numeric variables e.g. area, depth, perimeter, rise, run, pitch.
  vars: Record<string, number>;
};
export type Row = {
  warning?: string;
  document: string;
  page: number;
  sheet: string;
  item: Item;
  measure: Measure;
  quantity: number;
  unit: string;
};
export type Group = { name: string; unit: string; quantity: number };
export type Mode = Kind | "select" | "pan" | "calibrate" | "viewport" | "deduct";
export type TakeState = {
  pending?: Pick<Zone, "a" | "b" | "name" | "id">;
  page: TakePage;
  mode: Mode;
  selected: string;
  labels: Record<string, string>;
  showLabels: boolean;
  snap: boolean;
};
export type TakeEvents = {
  select: (id: string) => void;
  add: (points: Point[]) => void;
  status: (text: string) => void;
  view: (percent: number, angle: number) => void;
  draft: (pointCount: number) => void;
};
