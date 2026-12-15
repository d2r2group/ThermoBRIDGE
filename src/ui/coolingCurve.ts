// The cooling curve (plan §9 phase 23, §10.4 items 2–7): T up and t across, labelled *time →* with
// no numbers, since t has no unit. The axes are fitted to the whole path for this X₀ and hold still
// while T moves; the curve is drawn from the top down to the cooling point, with a dot there, and
// nothing below it. Each path event reached gets a thin tick across the curve with its name and T
// on hover ("Liquidus, 1043 K"); an arrest is always labelled ("Eutectic arrest, 634 K"). In this
// phase the curve sits in the left half of the slice panel's box, on its own T axis, with the
// right half empty, which an arrest's label may run into.

import { axisLeft, line, scaleLinear, select } from "d3";
import { timeAt, type CoolingCurve } from "../physics/enthalpy";
import type { PathEvent } from "../physics/path";
import { AXIS_LABELS, setAxisLabel } from "./axisLabels";
import { formatInvariantT, formatTemperature } from "./format";
import { MARGIN, SLICE_MARGIN, TICK_SPACING, type PlotSize } from "./geometry";
import { pathEventText } from "./logo";
import { attachPanel } from "./panel";
import type { State, Store } from "./state";

/** The curve's margins inside its half of the box: the diagram's left one for the T axis. */
const CURVE_MARGIN = { top: SLICE_MARGIN.top, right: 16, bottom: 28, left: MARGIN.left } as const;
/** Half the length of an event's tick across the curve, and its hover band's width, CSS px. */
const TICK_HALF = 5;
const TICK_HIT = 12;
/** An arrest's label above its flat stretch, CSS px. */
const ARREST_LIFT = 6;
/** The dot at the cooling point, CSS px. */
const DOT_R = 4;
/** The space between the T label and the widest tick label, CSS px, as panel.ts keeps it. */
const Y_LABEL_GAP = 4;

/** A path event as the curve marks it: where it is reached, and whether it is an arrest. */
export interface CurveMark {
  event: PathEvent;
  /** When the cooling reaches it: an arrest's start. */
  t: number;
  /** An arrest's end, or null for an event without one. */
  t1: number | null;
  /** "Liquidus, 1043 K", or "Eutectic arrest, 634 K". */
  text: string;
}

/** An arrest's name: "Eutectic arrest, 634 K". */
export const arrestText = (e: PathEvent) =>
  `${e.kind[0]!.toUpperCase()}${e.kind.slice(1)} arrest, ${formatInvariantT(e.T)}`;

/** The path events at or above T, in the order the cooling reaches them, as the curve marks them. */
export function curveMarks(
  events: readonly PathEvent[],
  curve: CoolingCurve,
  T: number,
): CurveMark[] {
  return events.flatMap((event, k): CurveMark[] => {
    if (event.T < T) return [];
    const arrest = curve.arrests.find((a) => a.event === k);
    return arrest
      ? [{ event, t: arrest.t0, t1: arrest.t1, text: arrestText(event) }]
      : [{ event, t: timeAt(curve, event.T), t1: null, text: pathEventText(event) }];
  });
}

/**
 * The curve's points from the top to the cooling point at time `now` and temperature T: every
 * point before `now`, then the cooling point itself.
 */
export function drawnCurve(curve: CoolingCurve, now: number, T: number): [number, number][] {
  const out: [number, number][] = [];
  for (const p of curve.points) {
    if (p.t > now || (p.t === now && p.T < T)) break;
    out.push([p.t, p.T]);
  }
  out.push([now, T]);
  return out;
}

/** The time of the cooling point: Play's, else when the curve reaches the cut. */
export const coolingNow = (state: Readonly<State>, curve: CoolingCurve) =>
  state.coolTime ?? timeAt(curve, state.cut);

/** Builds the cooling curve over the left half of the slice panel's box, inside `plots`. */
export function createCoolingCurve(plots: HTMLElement, store: Store): void {
  const box = document.createElement("div");
  box.className = "cooling-box";
  plots.append(box);
  const svg = select(box).append("svg").attr("role", "img");
  const plot = svg
    .append("g")
    .attr("transform", `translate(${CURVE_MARGIN.left},${CURVE_MARGIN.top})`);
  const frame = plot.append("path").attr("class", "frame").attr("aria-hidden", "true");
  const yAxis = plot.append("g").attr("class", "axis y-axis").attr("aria-hidden", "true");
  const xAxisLine = plot.append("line").attr("class", "domain-line").attr("aria-hidden", "true");
  const yLabel = svg.append<SVGTextElement>("text").attr("class", "axis-label y-label");
  setAxisLabel(yLabel.node()!, AXIS_LABELS.T);
  const xLabel = svg.append("text").attr("class", "axis-label x-label").text("time →");
  const curvePath = plot.append("path").attr("class", "cooling-curve").attr("aria-hidden", "true");
  const ticks = plot.append("g").attr("class", "curve-ticks");
  const labels = plot.append("g").attr("class", "arrest-labels").attr("aria-hidden", "true");
  const dot = plot
    .append("circle")
    .attr("class", "cooling-dot")
    .attr("r", DOT_R)
    .attr("aria-hidden", "true");
  const empty = plot
    .append("text")
    .attr("class", "cooling-empty")
    .text("The cooling path could not be computed");

  let size: PlotSize = { width: 0, height: 0 };

  const draw = () => {
    const state = store.state;
    if (state.mode !== "cool" || size.width <= 0) return;
    const { width, height } = size;
    svg
      .attr("width", width + CURVE_MARGIN.left + CURVE_MARGIN.right)
      .attr("height", height + CURVE_MARGIN.top + CURVE_MARGIN.bottom);
    frame.attr("d", `M0,0H${width}V${height}`);
    const y = scaleLinear().domain([state.window.Tmin, state.window.Tmax]).range([height, 0]);
    yAxis.call(
      axisLeft(y)
        .ticks(Math.floor(height / TICK_SPACING))
        .tickFormat((v) => String(v))
        .tickSizeOuter(0),
    );
    xAxisLine.attr("x1", 0).attr("x2", width).attr("y1", height).attr("y2", height);
    xLabel
      .attr("x", CURVE_MARGIN.left + width / 2)
      .attr("y", CURVE_MARGIN.top + height + CURVE_MARGIN.bottom - 8);
    placeLabel(yLabel.node()!, yAxis.node()!, height);

    const cooling = state.cooling;
    empty
      .attr("display", cooling ? "none" : null)
      .attr("x", width / 2)
      .attr("y", height / 2);
    if (!cooling) {
      curvePath.attr("d", null);
      dot.attr("display", "none");
      ticks.selectAll("*").remove();
      labels.selectAll("*").remove();
      svg.attr("aria-label", "Cooling curve: the cooling path could not be computed");
      return;
    }
    const { curve, path } = cooling;
    const x = scaleLinear()
      .domain([0, curve.duration || 1])
      .range([0, width]);
    const now = coolingNow(state, curve);
    curvePath.attr(
      "d",
      line<[number, number]>()
        .x(([t]) => x(t))
        .y(([, T]) => y(T))(drawnCurve(curve, now, state.cut)),
    );
    dot.attr("display", null).attr("cx", x(now)).attr("cy", y(state.cut));

    const marks = curveMarks(path.events, curve, state.cut);
    const groups = ticks
      .selectAll<SVGGElement, CurveMark>("g.curve-tick")
      .data(marks)
      .join((enter) => {
        const g = enter.append("g").attr("class", "curve-tick");
        g.append("title");
        g.append("line").attr("class", "tick-hit").attr("stroke-width", TICK_HIT);
        g.append("line").attr("class", "tick-mark");
        return g;
      })
      .attr("data-kind", (m) => m.event.kind)
      .attr("transform", (m) => `translate(${x(m.t)},${y(m.event.T)})`);
    groups.select("title").text((m) => m.text);
    groups
      .selectAll<SVGLineElement, CurveMark>("line")
      .attr("y1", -TICK_HALF)
      .attr("y2", TICK_HALF);
    labels
      .selectAll<SVGTextElement, CurveMark>("text")
      .data(marks.filter((m) => m.t1 !== null))
      .join("text")
      .attr("class", "arrest-label")
      .text((m) => m.text)
      .each(function (m) {
        // Above its flat stretch, from its start, into the box's empty right half if need be;
        // moved left where it would pass the box's right edge, but never past the T axis.
        const room = box.clientWidth - CURVE_MARGIN.left;
        const left = Math.max(0, Math.min(x(m.t), room - this.getComputedTextLength()));
        select(this)
          .attr("x", left)
          .attr("y", y(m.event.T) - ARREST_LIFT);
      });
    const arrests = marks.filter((m) => m.t1 !== null).map((m) => m.text);
    svg.attr(
      "aria-label",
      `Cooling curve of X₀ = ${cooling.X0.toFixed(3)}, at ${formatTemperature(state.cut)}` +
        (arrests.length ? `; arrests so far: ${arrests.join("; ")}` : ""),
    );
  };

  store.subscribe((state, prev) => {
    if (
      state.mode !== prev.mode ||
      state.cooling !== prev.cooling ||
      state.cut !== prev.cut ||
      state.coolTime !== prev.coolTime ||
      state.window !== prev.window
    )
      draw();
  });

  // Over the slice panel's box, under the diagram's SVG, in its left half.
  attachPanel(plots, store, (plot) => {
    const top = MARGIN.top + plot.height + MARGIN.bottom;
    const height = SLICE_MARGIN.top + plot.height + SLICE_MARGIN.bottom;
    const half = Math.floor((MARGIN.left + plot.width + MARGIN.right) / 2);
    box.style.top = `${top}px`;
    box.style.width = `${half}px`;
    box.style.height = `${height}px`;
    size = {
      width: Math.max(0, half - CURVE_MARGIN.left - CURVE_MARGIN.right),
      height: Math.max(0, height - CURVE_MARGIN.top - CURVE_MARGIN.bottom),
    };
    draw();
  });
  void document.fonts?.ready.then(draw);
}

/**
 * Puts the rotated T label halfway down the plot area, `Y_LABEL_GAP` left of the widest tick
 * label. The curve does not share panel.ts's `placeYLabel`, which lines up the labels of plots
 * that are drawn while this one is hidden.
 */
function placeLabel(label: SVGTextElement, yAxis: SVGGElement, height: number): void {
  const widest = Math.max(
    0,
    ...[...yAxis.querySelectorAll<SVGTextElement>(".tick text")].map((t) => t.getBBox().width),
  );
  const { y, height: h } = label.getBBox();
  const x = CURVE_MARGIN.left - 9 - widest - Y_LABEL_GAP - (y + h);
  label.setAttribute("transform", `translate(${x},${CURVE_MARGIN.top + height / 2}) rotate(-90)`);
}
