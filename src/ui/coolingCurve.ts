// The cooling curve (plan §9 phases 23–24, §10.4 items 2–7): T up and t across, labelled *time →*
// with no numbers, since t has no unit. The axes are fitted to the whole path for this X₀ and hold
// still while T moves; the curve is drawn from the top down to the cooling point, with a dot
// there, and nothing below it. Each path event reached gets a thin tick across the curve with its
// name and T on hover ("Liquidus, 1043 K"); an arrest is always labelled ("Eutectic arrest,
// 634 K"). Where it sits is coolingLayout.ts's: beside the diagram on its T axis, whose numbers
// it then leaves out, or under it on a T axis of its own.

import { axisLeft, line, scaleLinear, select } from "d3";
import { timeAt, type CoolingCurve } from "../physics/enthalpy";
import type { PathEvent } from "../physics/path";
import { AXIS_LABELS, setAxisLabel } from "./axisLabels";
import { formatInvariantT, formatTemperature } from "./format";
import { TICK_SPACING } from "./geometry";
import { pathEventText } from "./logo";
import type { State, Store } from "./state";

/** Where the curve's plot area sits in its SVG, and whether its T axis carries numbers. */
export interface CurveGeometry {
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
  /** False beside the diagram, whose T axis it shares: ticks without numbers, and no T label. */
  ownAxis: boolean;
}

export interface CurveHandle {
  svg: SVGSVGElement;
  /** Sets the curve's geometry and draws it. */
  resize(geometry: CurveGeometry): void;
  /** Draws `state`, at `geometry` (a figure export's) or the curve's own. */
  draw(state: Readonly<State>, geometry?: CurveGeometry): void;
}
/** Half the length of an event's tick across the curve, and its hover band's width, CSS px. */
const TICK_HALF = 5;
const TICK_HIT = 12;
/** An arrest's label above its flat stretch, CSS px. */
const ARREST_LIFT = 6;
/** The dot at the cooling point, CSS px. */
const DOT_R = 4;
/** The space between the T label and the widest tick label, CSS px, as panel.ts keeps it. */
const Y_LABEL_GAP = 4;
/** The *time →* label's baseline below the plot area, CSS px, at most the bottom margin. */
const X_LABEL_DROP = 20;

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

/** Builds the cooling curve in `box`; `resize` gives it its size. */
export function createCoolingCurve(box: HTMLElement, store: Store): CurveHandle {
  const svg = select(box).append("svg").attr("class", "cooling-curve-svg").attr("role", "img");
  const plot = svg.append("g");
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

  let own: CurveGeometry = {
    width: 0,
    height: 0,
    margin: { top: 0, right: 0, bottom: 0, left: 0 },
    ownAxis: true,
  };

  const draw = (state: Readonly<State> = store.state, geometry: CurveGeometry = own) => {
    if (state.mode !== "cool" || geometry.width <= 0) return;
    const { width, height, margin, ownAxis } = geometry;
    svg
      .attr("width", width + margin.left + margin.right)
      .attr("height", height + margin.top + margin.bottom);
    plot.attr("transform", `translate(${margin.left},${margin.top})`);
    frame.attr("d", `M0,0H${width}V${height}`);
    const y = scaleLinear().domain([state.window.Tmin, state.window.Tmax]).range([height, 0]);
    yAxis.call(
      axisLeft(y)
        .ticks(Math.floor(height / TICK_SPACING))
        .tickFormat((v) => (ownAxis ? String(v) : ""))
        .tickSizeOuter(0),
    );
    xAxisLine.attr("x1", 0).attr("x2", width).attr("y1", height).attr("y2", height);
    xLabel
      .attr("x", margin.left + width / 2)
      .attr("y", margin.top + height + Math.min(margin.bottom, X_LABEL_DROP));
    yLabel.attr("display", ownAxis ? null : "none");
    if (ownAxis) placeLabel(yLabel.node()!, yAxis.node()!, height, margin);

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
        // Above its flat stretch, from its start; moved left where it would pass the SVG's right
        // edge, but never past the T axis.
        const room = width + margin.right;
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
      draw(state);
  });
  void document.fonts?.ready.then(() => draw());

  return {
    svg: svg.node()!,
    resize(geometry) {
      own = geometry;
      draw();
    },
    draw,
  };
}

/**
 * Puts the rotated T label halfway down the plot area, `Y_LABEL_GAP` left of the widest tick
 * label. The curve does not share panel.ts's `placeYLabel`, which lines up the labels of plots
 * that are drawn while this one is hidden.
 */
function placeLabel(
  label: SVGTextElement,
  yAxis: SVGGElement,
  height: number,
  margin: CurveGeometry["margin"],
): void {
  const widest = Math.max(
    0,
    ...[...yAxis.querySelectorAll<SVGTextElement>(".tick text")].map((t) => t.getBBox().width),
  );
  const { y, height: h } = label.getBBox();
  const x = margin.left - 9 - widest - Y_LABEL_GAP - (y + h);
  label.setAttribute("transform", `translate(${x},${margin.top + height / 2}) rotate(-90)`);
}
