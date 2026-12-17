// The Y axes of the three plots that have one (plan §13.2 CR5): the diagram's and the cooling
// curve's T axis and the slice panel's g axis, built one way, and their rotated labels placed
// beside the widest tick label. The diagram's and the slice panel's labels share one vertical
// line; the curve, drawn while those are hidden, keeps its own.

import { axisLeft, select, type ScaleLinear } from "d3";
import { fixedOffset, TICK_SPACING } from "./geometry";

/** How an axis numbers its ticks: as plain numbers, in d3's format (with a true minus), or not. */
export type TickLabels = "plain" | "d3" | "none";

/**
 * Draws a left Y axis for `y` in `g`, on a plot area `height` px tall: about one tick per
 * TICK_SPACING px, at least `minTicks`, with no outer ticks; as a figure export draws it with
 * `exporting` (`fixedOffset`).
 */
export function drawYAxis(
  g: SVGGElement,
  y: ScaleLinear<number, number>,
  height: number,
  {
    exporting,
    labels,
    minTicks = 0,
  }: { exporting: boolean; labels: TickLabels; minTicks?: number },
): void {
  const axis = fixedOffset(axisLeft(y), exporting)
    .ticks(Math.max(minTicks, Math.floor(height / TICK_SPACING)))
    .tickSizeOuter(0);
  if (labels === "plain") axis.tickFormat((v) => String(v));
  else if (labels === "none") axis.tickFormat(() => "");
  axis(select(g));
}

/** The space between the Y-axis label and the widest tick label, in CSS px. */
const Y_LABEL_GAP = 4;
/** How far left of the axis d3 ends a tick label: a 6 px tick and 3 px of padding, CSS px. */
const TICK_LABEL_INSET = 9;

/** Each group's Y-axis labels, with their axis and where to centre them, as last placed. */
const groups = new Map<
  string,
  Map<SVGTextElement, { yAxis: SVGGElement; height: number; margin: { top: number; left: number } }>
>();

/**
 * Puts the rotated Y-axis `label` halfway down a plot area `height` px tall, and the labels of
 * `group` on one vertical line, Y_LABEL_GAP px left of the widest tick label of any of their
 * axes. Each plot calls it after redrawing `yAxis`, so the line follows the group's ticks. With
 * the widest tick labels the axis labels reach past the SVG's left edge, into the page's padding.
 */
export function placeYLabel(
  label: SVGTextElement,
  yAxis: SVGGElement,
  height: number,
  margin: { top: number; left: number },
  group: string,
): void {
  let labels = groups.get(group);
  if (!labels) groups.set(group, (labels = new Map()));
  labels.set(label, { yAxis, height, margin });
  const entries = [...labels];
  const widest = Math.max(
    0,
    ...entries.flatMap(([, { yAxis }]) =>
      [...yAxis.querySelectorAll<SVGTextElement>(".tick text")].map((t) => t.getBBox().width),
    ),
  );
  // Before the rotation, a label's bottom edge is the side that faces the tick labels.
  const reach = Math.max(
    ...entries.map(([el]) => {
      const { y, height: h } = el.getBBox();
      return y + h;
    }),
  );
  for (const [el, { height, margin }] of entries) {
    const x = margin.left - TICK_LABEL_INSET - widest - Y_LABEL_GAP - reach;
    el.setAttribute("transform", `translate(${x},${margin.top + height / 2}) rotate(-90)`);
  }
}
