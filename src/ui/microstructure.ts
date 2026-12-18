// The cooling mode's microstructure (plan §9 phase 24, §10.4 item 12): a square schematic of the
// ledger of constituents at the cooling point's T, laid out in micro/layout.ts from the shapes of
// micro/geometry.ts, with a key below it (micro/key.ts) naming each constituent and its share.

import { select, type Selection } from "d3";
import {
  constituentsAt,
  type ConstituentAt,
  type ConstituentKind,
  type Ledger,
} from "../physics/constituents";
import { uniqueId } from "./dom";
import { formatTemperature } from "./format";
import { cellsOf, type Family, type Region, type Shape } from "./micro/geometry";
import { keyLine, keyOf, TINTS, tintsOf, type KeyItem, type Tint } from "./micro/key";
import { layoutMicro, type Micro, type PiecePhase } from "./micro/layout";
import { COOLING_FAILED, type PanelHandle } from "./panel";
import { changed, type State, type Store } from "./state";

/** Where the square sits in its SVG, and its side, CSS px. */
export interface MicroGeometry {
  side: number;
  margin: { top: number; right: number; bottom: number; left: number };
}

/** A line of the key, its swatch and its gap to the next, CSS px. */
const KEY_LINE = 16;
/** How many layouts the view keeps per path; a Play run makes one per frame. */
const LAYOUTS_KEPT = 64;
const KEY_GAP = 10;
const SWATCH = 10;

/** A scaled copy of a shape as path data, in px. */
function shapePath(s: Shape, k: number, px: number): string {
  if (k <= 0) return "";
  if (!s.poly) {
    const r = s.r * k * px;
    const x = s.cx * px;
    const y = s.cy * px;
    return `M${f(x - r)},${f(y)}a${f(r)},${f(r)} 0 1,0 ${f(2 * r)},0a${f(r)},${f(r)} 0 1,0 ${f(-2 * r)},0Z`;
  }
  return (
    s.poly
      .map(
        ([x, y], i) =>
          `${i ? "L" : "M"}${f((s.cx + k * (x - s.cx)) * px)},${f((s.cy + k * (y - s.cy)) * px)}`,
      )
      .join("") + "Z"
  );
}

/** A coordinate to 0.01 px. */
const f = (v: number) => String(Math.round(v * 100) / 100);

/** The path data of a piece's ring in the shapes `which` (all by default), in px. */
function ringPath(region: Region, px: number, which?: readonly number[]): string {
  const shapes = which ? which.map((k) => region.family.shapes[k]!) : region.family.shapes;
  return shapes.map((s) => shapePath(s, region.k1, px) + shapePath(s, region.k0, px)).join("");
}

/** The tint's colour as a CSS value. */
const colour = (t: Tint) => `var(${TINTS[t]})`;

/**
 * Builds the microstructure's SVG in `box`, the square with its key under it. It draws in the
 * cooling mode only; `resize` gives it its size. While X₀ is dragged (`State.cool.x0Moving`) it
 * keeps its last drawing, faded, until the release.
 */
export function createMicrostructure(box: HTMLElement, store: Store): PanelHandle<MicroGeometry> {
  const svg = select(box).append("svg").attr("class", "microstructure").attr("role", "img");
  const defs = svg.append("defs");
  const square = svg.append("g").attr("class", "micro-square");
  const pieces = square.append("g").attr("class", "micro-pieces");
  const frame = square.append("rect").attr("class", "micro-frame").attr("aria-hidden", "true");
  const empty = square.append("text").attr("class", "micro-empty").text(COOLING_FAILED);
  const key = svg.append("g").attr("class", "micro-key").attr("aria-hidden", "true");
  let own: MicroGeometry = { side: 0, margin: { top: 0, right: 0, bottom: 0, left: 0 } };
  let cells: { X0: number; family: Family } | null = null;
  const cellsFor = (X0: number) => {
    if (cells?.X0 !== X0) cells = { X0, family: cellsOf(X0) };
    return cells.family;
  };
  // The layouts made for each path's ledger, by T and side, so that a redraw of the same state
  // (a resize back, the figure export's redraw) lays nothing out again.
  const layouts = new WeakMap<Ledger, Map<string, Micro>>();
  const layoutFor = (
    l: Ledger,
    at: readonly ConstituentAt[],
    X0: number,
    T: number,
    side: number,
  ) => {
    let made = layouts.get(l);
    if (!made) layouts.set(l, (made = new Map()));
    const key = `${T} ${side}`;
    let micro = made.get(key);
    if (!micro) {
      micro = layoutMicro(l, at, X0, side, cellsFor(X0));
      if (made.size >= LAYOUTS_KEPT) made.delete(made.keys().next().value!);
      made.set(key, micro);
    }
    return micro;
  };
  // A unique prefix for the lamellae's patterns, should the page hold more than one panel.
  const prefix = uniqueId("micro");

  const draw = (state: Readonly<State>, geometry: MicroGeometry = own) => {
    if (state.mode !== "cool" || geometry.side <= 0) return;
    const { side, margin } = geometry;
    square.attr("transform", `translate(${margin.left},${margin.top})`);
    frame.attr("width", side).attr("height", side);
    const cooling = state.cool.path;
    empty
      .attr("display", cooling ? "none" : null)
      .attr("x", side / 2)
      .attr("y", side / 2);
    let items: KeyItem[] = [];
    let paint: Paint = { paths: [], patterns: [] };
    if (cooling) {
      const at = constituentsAt(cooling.ledger, state.cut);
      const rules = state.diagram.naming;
      const micro = layoutFor(cooling.ledger, at, cooling.X0, state.cut, side);
      paint = paintOf(micro, tintsOf(cooling.ledger, rules), side, prefix);
      items = keyOf(cooling.ledger, at, rules, micro.swapped);
    }
    drawPieces(pieces, defs, paint);
    drawKey(key, items, side, margin);
    const height = margin.top + side + (items.length ? KEY_GAP + items.length * KEY_LINE : 0);
    svg.attr("width", margin.left + side + margin.right).attr("height", height + margin.bottom);
    svg.attr(
      "aria-label",
      cooling
        ? `Microstructure at ${formatTemperature(state.cut)}: ${items.map(keyLine).join(", ")}`
        : `Microstructure: ${COOLING_FAILED.toLowerCase()}`,
    );
  };

  // While X₀ is dragged the square keeps its last grains, faded, and redraws on the release, as
  // each X₀ would reshuffle them.
  store.watch(["cool.x0Moving", "mode", "cool.path", "cut", "diagram"], (state, prev) => {
    svg.classed("held", state.cool.x0Moving);
    if (state.cool.x0Moving && !changed(state, prev, ["mode", "diagram"])) return;
    draw(state);
  });

  return {
    svg: svg.node()!,
    resize(geometry) {
      own = geometry;
      draw(store.state);
    },
    draw,
  };
}

/** One path of the square: a piece, or a colony's shapes at one angle. */
interface PiecePath {
  /** The piece's constituent, with the angle's place for a colony; unique in the drawing. */
  key: string;
  liquid: boolean;
  kind: ConstituentKind;
  fill: string;
  d: string;
}

/** A colony's lamellae at one angle: stripes of the phases' shares of the period. */
interface Pattern {
  id: string;
  period: number;
  angle: number;
  stripes: { x: number; width: number; fill: string }[];
}

/** What the square paints: its paths in order, and the patterns they use. */
interface Paint {
  paths: PiecePath[];
  patterns: Pattern[];
}

/** The paths and patterns of `micro` on a `side` px square, the patterns' ids from `prefix`. */
function paintOf(micro: Micro, tints: Map<number, Tint>, side: number, prefix: string): Paint {
  const paths: PiecePath[] = [];
  const patterns: Pattern[] = [];
  const seen = new Map<number, number>();
  for (const piece of micro.pieces) {
    const tintAt = (p: PiecePhase) => tints.get(p.phase) ?? "alpha";
    const liquid = piece.phases.every((p) => {
      const t = tintAt(p);
      return t === "l1" || t === "l2";
    });
    // A constituent is one piece, but should one come twice, its keys stay apart.
    const n = seen.get(piece.constituent) ?? 0;
    seen.set(piece.constituent, n + 1);
    const base = `${piece.constituent}${n ? `.${n}` : ""}`;
    const { kind } = piece;
    if (piece.phases.length === 1) {
      const fill = colour(tintAt(piece.phases[0]!));
      paths.push({ key: base, liquid, kind, fill, d: ringPath(piece.region, side) });
      continue;
    }
    // Lamellae: one pattern per angle, its stripes the phases' shares of the period.
    const byAngle = new Map<number, number[]>();
    piece.region.family.shapes.forEach((s, k) => {
      const list = byAngle.get(s.angle);
      if (list) list.push(k);
      else byAngle.set(s.angle, [k]);
    });
    const period = piece.period * side;
    [...byAngle].forEach(([angle, which], j) => {
      const id = `${prefix}-${base}-${j}`;
      let x = 0;
      const stripes = piece.phases.map((p) => {
        const stripe = { x, width: p.share * period, fill: colour(tintAt(p)) };
        x += stripe.width;
        return stripe;
      });
      patterns.push({ id, period, angle, stripes });
      const d = ringPath(piece.region, side, which);
      paths.push({ key: `${base}-${j}`, liquid, kind, fill: `url(#${id})`, d });
    });
  }
  return { paths, patterns };
}

/** Paints `paint` into `group`, its patterns in `defs`, each joined by its key. */
function drawPieces(
  group: Selection<SVGGElement, unknown, null, undefined>,
  defs: Selection<SVGDefsElement, unknown, null, undefined>,
  { paths, patterns }: Paint,
): void {
  defs
    .selectAll<SVGPatternElement, Pattern>("pattern")
    .data(patterns, (p) => p.id)
    .join((enter) => enter.append("pattern").attr("patternUnits", "userSpaceOnUse"))
    .attr("id", (p) => p.id)
    .attr("width", (p) => p.period)
    .attr("height", (p) => p.period)
    .attr("patternTransform", (p) => `rotate(${f((p.angle * 180) / Math.PI)})`)
    .each(function (p) {
      select(this)
        .selectAll("rect")
        .data(p.stripes)
        .join("rect")
        .attr("x", (r) => f(r.x))
        .attr("y", 0)
        .attr("width", (r) => f(r.width))
        .attr("height", p.period)
        .style("fill", (r) => r.fill);
    });
  group
    .selectAll<SVGPathElement, PiecePath>("path")
    .data(paths, (p) => p.key)
    .join((enter) => enter.append("path").attr("fill-rule", "evenodd"))
    .attr("class", (p) => `micro-piece${p.liquid ? " liquid" : ""}`)
    .attr("data-kind", (p) => p.kind)
    .style("fill", (p) => p.fill)
    .attr("d", (p) => p.d)
    // In the order they are painted.
    .order();
}

/**
 * Draws the key under the square: a swatch and a line per item, each row joined by its
 * constituent's text, so that a change of its percentage updates the row in place.
 */
function drawKey(
  key: Selection<SVGGElement, unknown, null, undefined>,
  items: readonly KeyItem[],
  side: number,
  margin: MicroGeometry["margin"],
): void {
  key.attr("transform", `translate(${margin.left},${margin.top + side + KEY_GAP})`);
  key
    .selectAll<SVGGElement, KeyItem>("g.micro-key-item")
    .data(items, (item) => item.text)
    .join((enter) => {
      const row = enter.append("g").attr("class", "micro-key-item");
      row
        .append("rect")
        .attr("class", "micro-swatch-frame")
        .attr("y", 2)
        .attr("width", SWATCH)
        .attr("height", SWATCH);
      row
        .append("text")
        .attr("x", SWATCH + 6)
        .attr("y", SWATCH + 1);
      return row;
    })
    .attr("transform", (_, k) => `translate(0,${k * KEY_LINE})`)
    .each(function (item) {
      const row = select(this);
      const sw = item.tints.length;
      // The swatch's stripes under its frame.
      row
        .selectAll<SVGRectElement, Tint>("rect.micro-swatch")
        .data(item.tints)
        .join((enter) => enter.insert("rect", ".micro-swatch-frame").attr("class", "micro-swatch"))
        .attr("x", (_, j) => (j * SWATCH) / sw)
        .attr("y", 2)
        .attr("width", SWATCH / sw)
        .attr("height", SWATCH)
        .style("fill", (t) => colour(t));
      row.select("text").text(keyLine(item));
    })
    .order();
}
