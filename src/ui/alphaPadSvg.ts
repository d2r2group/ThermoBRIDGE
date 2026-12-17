// The α mode's pad (plan §9 phase 17), drawn by alphaPad.ts: a square with α_s across and α_l
// up crossing like a plus sign, its quadrants shaded as a checkerboard (the knob's more) with the
// signs of Δh^{M,L} and Δh^{M,S} in their outer corners, the seven grid presets as open dots, and
// the knob.

import { select } from "d3";
import { PANELS, PRESETS } from "../physics/presets";
import { padXY, type Alphas } from "./alphaKnob";
import { ALPHA_MAX, type AlphaPoint } from "./alphaPoint";
import { AXIS_LABELS, setAxisLabel, type LabelPart } from "./axisLabels";
import { signed } from "./format";
import { CUT_KNOB_R, HIT_BAND } from "./geometry";
import { ALPHA_GRIP } from "./icons";

/** The pad's ticks, kJ/mol: every 10, the 0 numbered once at the crossing. */
const TICKS = [-30, -20, -10, 10, 20, 30];
/** The least pad side that numbers every tick, CSS px; a smaller pad numbers ±30 and 0 only. */
const ALL_TICK_LABELS = 220;
/** The radius of a grid preset's open dot, CSS px. */
const PRESET_R = 4;
/** The pad's quadrants by the signs of α_s and α_l, (+,+) first, anticlockwise. */
const QUADRANTS = [
  { s: 1, l: 1 },
  { s: -1, l: 1 },
  { s: -1, l: -1 },
  { s: 1, l: -1 },
] as const;
type Quadrant = (typeof QUADRANTS)[number];
/**
 * Whether the knob at `p` is in quadrant `q`: on an axis, only in the (+,+) or (−,−) quadrant
 * beside it; at the crossing, in none.
 */
export const inQuadrant = (q: Quadrant, { alphaS, alphaL }: Alphas) =>
  (alphaS !== 0 || alphaL !== 0) &&
  (alphaS * alphaL !== 0 || q.s === q.l) &&
  alphaS * q.s >= 0 &&
  alphaL * q.l >= 0;
/**
 * A quadrant's corner text, a line each: the sign of Δh^{M,L} and of Δh^{M,S}, which are those of
 * α_l and α_s (Δh^M = α X(1 − X)).
 */
export const cornerLines = (q: Quadrant): LabelPart[][] => [
  ["Δ", { symbol: "h", sup: "M,L" }, q.l > 0 ? " > 0" : " < 0"],
  ["Δ", { symbol: "h", sup: "M,S" }, q.s > 0 ? " > 0" : " < 0"],
];
/**
 * The least pad side that shows the corner text, CSS px: below it, the (+,+) corner's runs into
 * the α_l label beside the axis.
 */
const CORNER_TEXT = 240;
/** The corner text's inset from the pad's edges, its top line's baseline and line gap, CSS px. */
const CORNER_INSET = 4;
const CORNER_TOP = 16;
const CORNER_LINE = 15;
/** The seven grid presets (plan §2.1), which the pad marks: the menu's presets from PANELS. */
export const GRID_PRESETS = PRESETS.filter((p) =>
  Object.values(PANELS).some((q) => q.params === p.params),
);
/** The knob's spoken value: "αₛ +15, αₗ 0 kJ/mol". */
export const knobText = ({ alphaS, alphaL }: Alphas) =>
  `αₛ ${signed(alphaS)}, αₗ ${signed(alphaL)} kJ/mol`;

/** The pad's SVG, which `draw` lays out at a side and moves the knob on. */
export interface PadSvg {
  svg: SVGSVGElement;
  knob: SVGGElement;
  /** Lays the pad out at `side` px. */
  layout(side: number): void;
  /** Puts the knob at `point` on a pad `side` px wide, hides the presets with a compound. */
  draw(point: AlphaPoint, side: number): void;
  /** Outlines the knob in --warning where its position cannot be computed. */
  setFailed(failed: boolean): void;
}

/** Builds the pad's SVG in `cell`. */
export function createPadSvg(cell: HTMLElement): PadSvg {
  // ---- The pad.
  const svg = select(cell)
    .append("svg")
    .attr("role", "group")
    .attr("aria-label", "α pad: the interaction parameters α_s and α_l");
  const svgNode = svg.node() as SVGSVGElement;
  const area = svg.append("rect").attr("class", "pad-area").attr("aria-hidden", "true");
  // The four quadrants, (+,+) and (−,−) shaded as a checkerboard, the knob's (`inQuadrant`)
  // shaded more.
  const quadrants = svg
    .append("g")
    .attr("class", "pad-quadrants")
    .attr("aria-hidden", "true")
    .selectAll("rect")
    .data(QUADRANTS)
    .join("rect")
    .attr("class", (q) => (q.s === q.l ? "pad-quadrant same-sign" : "pad-quadrant"))
    .attr("data-quadrant", (q) => `${q.s > 0 ? "+" : "-"}${q.l > 0 ? "+" : "-"}`);
  // In each quadrant's outer corner, the signs of Δh^{M,L} and Δh^{M,S}, under the presets.
  const corners = svg.append("g").attr("class", "pad-corners").attr("aria-hidden", "true");
  const cornerTexts = corners
    .selectAll<SVGTextElement, unknown>("text")
    .data(QUADRANTS.flatMap((q) => cornerLines(q).map((parts, row) => ({ q, row, parts }))))
    .join("text")
    // Coloured by the sign: Δh^{M,L} on the first line has α_l's, Δh^{M,S} on the second α_s's.
    .attr(
      "class",
      ({ q, row }) => `pad-corner ${(row === 0 ? q.l : q.s) > 0 ? "positive" : "negative"}`,
    )
    .attr("data-quadrant", ({ q }) => `${q.s > 0 ? "+" : "-"}${q.l > 0 ? "+" : "-"}`)
    .attr("text-anchor", ({ q }) => (q.s > 0 ? "end" : "start"))
    .each(function ({ parts }) {
      setAxisLabel(this, parts);
    });
  const axes = svg.append("g").attr("class", "pad-axes").attr("aria-hidden", "true");
  const presets = svg.append("g").attr("class", "pad-presets");
  const knob = svg
    .append("g")
    .attr("class", "alpha-knob")
    .attr("role", "slider")
    .attr("tabindex", 0)
    .attr("aria-label", "Interaction parameters α_s and α_l (kJ/mol)")
    .attr("aria-valuemin", -ALPHA_MAX)
    .attr("aria-valuemax", ALPHA_MAX);
  knob
    .append("circle")
    .attr("class", "alpha-knob-target")
    .attr("r", HIT_BAND / 2);
  const ping = knob.append("circle").attr("class", "alpha-knob-ping").attr("r", CUT_KNOB_R);
  knob.node()!.addEventListener("focus", () => ping.remove(), { once: true });
  // The cut handle's solid knob, with a grip of four chevrons: it moves both ways.
  const face = knob.append("g").attr("class", "alpha-knob-face");
  face.append("circle").attr("class", "alpha-knob-dot").attr("r", CUT_KNOB_R);
  face.append("path").attr("class", "alpha-knob-grip").attr("d", ALPHA_GRIP);

  const label = (parts: readonly LabelPart[]) => {
    const text = axes.append<SVGTextElement>("text").attr("class", "pad-label halo-text");
    setAxisLabel(text.node()!, parts);
    return text;
  };
  const sLabel = label(AXIS_LABELS.alphaS).attr("text-anchor", "end");
  const lLabel = label(AXIS_LABELS.alphaL).attr("text-anchor", "start");

  presets
    .selectAll("circle")
    .data(GRID_PRESETS)
    .join("circle")
    .attr("class", "pad-preset")
    .attr("data-preset", (p) => p.id)
    .attr("r", PRESET_R)
    .append("title")
    .text((p) => p.label);

  const drawPad = (side: number) => {
    svg.attr("width", side).attr("height", side);
    area.attr("width", side).attr("height", side);
    const mid = side / 2;
    quadrants
      .attr("x", (q) => (q.s > 0 ? mid : 0))
      .attr("y", (q) => (q.l > 0 ? 0 : mid))
      .attr("width", mid)
      .attr("height", mid);
    corners.attr("display", side >= CORNER_TEXT ? null : "none");
    cornerTexts
      .attr("x", ({ q }) => (q.s > 0 ? side - CORNER_INSET : CORNER_INSET))
      .attr("y", ({ q, row }) =>
        q.l > 0
          ? CORNER_TOP + row * CORNER_LINE
          : side - CORNER_INSET - 2 - (1 - row) * CORNER_LINE,
      );
    const at = (v: number) => padXY({ alphaS: v, alphaL: 0 }, side).x;
    axes
      .selectAll("line.pad-axis")
      .data([
        [0, mid, side, mid],
        [mid, 0, mid, side],
      ])
      .join("line")
      .attr("class", "pad-axis")
      .attr("x1", (d) => d[0]!)
      .attr("y1", (d) => d[1]!)
      .attr("x2", (d) => d[2]!)
      .attr("y2", (d) => d[3]!);
    // Across under the α_s axis and down left of the α_l axis, with one 0 at the crossing.
    const ticks = [
      ...TICKS.map((v) => ({ v, x: at(v), y: mid, across: true })),
      ...TICKS.map((v) => ({ v, x: mid, y: side - at(v), across: false })),
    ];
    axes
      .selectAll("line.pad-tick")
      .data(ticks)
      .join("line")
      .attr("class", "pad-tick")
      .attr("x1", (d) => (d.across ? d.x : d.x - 3))
      .attr("x2", (d) => (d.across ? d.x : d.x + 3))
      .attr("y1", (d) => (d.across ? d.y - 3 : d.y))
      .attr("y2", (d) => (d.across ? d.y + 3 : d.y));
    axes
      .selectAll("text.pad-tick-label")
      .data([
        ...ticks.filter((d) => side >= ALL_TICK_LABELS || Math.abs(d.v) === ALPHA_MAX),
        { v: 0, x: mid, y: mid, across: true },
      ])
      .join("text")
      .attr("class", "pad-tick-label")
      .attr("text-anchor", (d) => (d.across && d.v !== 0 ? "middle" : "end"))
      .attr("x", (d) => (d.across && d.v !== 0 ? d.x : d.x - 5))
      .attr("y", (d) => (d.across ? d.y + 5 : d.y))
      .attr("dy", (d) => (d.across ? "0.71em" : "0.32em"))
      .text((d) => signed(d.v));
    sLabel.attr("x", side - 2).attr("y", mid - 6);
    lLabel
      .attr("x", mid + 6)
      .attr("y", 4)
      .attr("dy", "0.71em");
    presets
      .selectAll<SVGCircleElement, (typeof GRID_PRESETS)[number]>("circle")
      .attr("cx", (p) => padXY(p.params, side).x)
      .attr("cy", (p) => padXY(p.params, side).y);
  };

  return {
    svg: svgNode,
    knob: knob.node()!,
    layout: drawPad,
    draw(point, side) {
      const { x, y } = padXY(point, side);
      knob
        .attr("transform", `translate(${x},${y})`)
        .attr("aria-valuenow", point.alphaS)
        .attr("aria-valuetext", knobText(point));
      quadrants.classed("active", (q) => inQuadrant(q, point));
      // The grid presets have no compound, so their dots go while there is one.
      presets.attr("display", point.compound ? "none" : null);
    },
    setFailed(failed) {
      knob.classed("failed", failed);
    },
  };
}
