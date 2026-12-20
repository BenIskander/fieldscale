import type { Sheet } from "./project.ts";
import type { Point } from "./takeoff-types.ts";

const ns = "http://www.w3.org/2000/svg";
const teal = "#087c73",
  mint = "#42c8a5",
  orange = "#d56622",
  purple = "#7751b5",
  amber = "#e49a17";
type Attributes = Record<string, string | number>;

function element<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attributes): SVGElementTagNameMap[K] {
  const node = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

const path = (points: Point[], closed = false) =>
  points.length ? `M ${points.map((p) => `${p.x} ${p.y}`).join(" L ")}${closed ? " Z" : ""}` : "";
const stroke = {
  "vector-effect": "non-scaling-stroke",
  "stroke-linejoin": "round",
  "stroke-linecap": "round",
};
const corners = (a: Point, b: Point): Point[] => [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];

/** Draw in upright sheet coordinates. Only selection mode exposes hit targets. */
export function draw(
  overlay: SVGSVGElement,
  s: Sheet,
  selected: string,
  tool: string,
  draft: Point[],
  highlight?: string,
): void {
  overlay.replaceChildren();
  const layer = element("g", {});
  const handles = element("g", {});
  overlay.append(layer);
  const append = (node: SVGElement) => layer.append(node);
  const selecting = tool === "select";
  for (const zone of s.zones) {
    append(
      element("path", {
        ...stroke,
        d: path(corners(zone.a, zone.b), true),
        fill: "none",
        stroke: "#2676a4",
        "stroke-width": 1.5,
        "stroke-dasharray": "7 5",
        "pointer-events": "none",
      }),
    );
  }
  for (const t of s.items) {
    const active = selected === t.id || highlight === t.id;
    const id: Attributes = selecting ? { "data-id": t.id } : { "pointer-events": "none" };
    const width = active ? 3 : 2;
    const closed = t.kind === "area" || t.kind === "volume" || t.kind === "perimeter";
    if (closed) {
      const d = [path(t.points, true), ...t.holes.map((ring) => path(ring, true))].join(" ");
      append(
        element("path", {
          ...stroke,
          ...id,
          d,
          fill: mint,
          "fill-opacity": active ? 0.27 : 0.17,
          "fill-rule": "evenodd",
          stroke: "none",
        }),
      );
      append(
        element("path", {
          ...stroke,
          ...id,
          d: path(t.points, true),
          fill: "none",
          stroke: teal,
          "stroke-width": width,
          "pointer-events": selecting ? "stroke" : "none",
        }),
      );
      for (const ring of t.holes)
        append(
          element("path", {
            ...stroke,
            ...id,
            d: path(ring, true),
            fill: "none",
            stroke: orange,
            "stroke-width": width,
            "stroke-dasharray": "5 4",
            "pointer-events": selecting ? "stroke" : "none",
          }),
        );
    } else if (t.kind === "count") {
      for (const p of t.points) {
        // Radius is in sheet coordinates while the rim remains a constant screen width.
        append(
          element("circle", {
            ...stroke,
            ...id,
            cx: p.x,
            cy: p.y,
            r: active ? 5.5 : 4.5,
            fill: amber,
            stroke: "#fff",
            "stroke-width": active ? 2 : 1.5,
          }),
        );
      }
    } else {
      append(
        element("path", {
          ...stroke,
          ...id,
          d: path(t.points),
          fill: "none",
          stroke: purple,
          "stroke-width": width,
          "pointer-events": selecting ? "stroke" : "none",
        }),
      );
      // A wider transparent stroke makes a thin path easier to select.
      if (selecting)
        append(
          element("path", {
            ...stroke,
            "data-id": t.id,
            d: path(t.points),
            fill: "none",
            stroke: "transparent",
            "stroke-width": 12,
            "pointer-events": "stroke",
          }),
        );
    }
    if (selecting && selected === t.id) {
      const rings = [t.points, ...t.holes];
      rings.forEach((ring, r) => {
        ring.forEach((p, i) => {
          handles.append(
            element("circle", {
              ...stroke,
              "data-id": t.id,
              "data-index": i,
              "data-ring": r - 1,
              cx: p.x,
              cy: p.y,
              r: 4.5,
              fill: "#fff",
              stroke: r ? orange : closed ? teal : purple,
              "stroke-width": 2,
              cursor: "move",
            }),
          );
        });
      });
    }
  }
  if (tool === "evidence") {
    for (const scale of [s.scale, ...s.zones.map((z) => z.scale)]) {
      if (!scale) continue;
      for (const [index, ref] of [scale.primary, scale.check].entries()) {
        if (!ref) continue;
        const color = index ? "#d56622" : "#126cba";
        append(
          element("path", {
            ...stroke,
            d: path(ref.points),
            fill: "none",
            stroke: color,
            "stroke-width": 2.5,
            ...(index ? { "stroke-dasharray": "6 4" } : {}),
            "pointer-events": "none",
          }),
        );
        for (const p of ref.points)
          append(
            element("circle", {
              ...stroke,
              cx: p.x,
              cy: p.y,
              r: 4,
              fill: "#fff",
              stroke: color,
              "stroke-width": 2,
              "pointer-events": "none",
            }),
          );
      }
    }
  }
  if (draft.length) {
    const color =
      tool === "count"
        ? amber
        : tool === "cut"
          ? orange
          : ["area", "volume", "perimeter"].includes(tool)
            ? teal
            : purple;
    const preview = tool === "region" && draft.length >= 2 ? corners(draft[0], draft[1]) : draft;
    append(
      element("path", {
        ...stroke,
        d: path(
          preview,
          preview.length > 2 && ["area", "volume", "perimeter", "cut", "region"].includes(tool),
        ),
        fill: draft.length > 2 && ["area", "volume", "perimeter", "cut"].includes(tool) ? color : "none",
        "fill-opacity": 0.12,
        stroke: color,
        "stroke-width": 2,
        "stroke-dasharray": "5 4",
        "pointer-events": "none",
      }),
    );
    for (const p of draft)
      append(
        element("circle", {
          ...stroke,
          cx: p.x,
          cy: p.y,
          r: 3.5,
          fill: color,
          stroke: "#fff",
          "stroke-width": 1.5,
          "pointer-events": "none",
        }),
      );
  }
  layer.append(handles);
}
