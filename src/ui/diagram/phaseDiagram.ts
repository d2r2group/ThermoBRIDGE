// The T-X phase diagram (plan §4 item 1), adapted from pTerrain's ui/phaseDiagram.ts: the SVG with
// its layers from the bottom up, the axes with the component names under the ends of the X axis,
// the plot size, and the subscription that redraws what a change touches. The layers draw
// themselves: the field fills and labels (fieldsLayer.ts), the lines (linesLayer.ts), the
// marked points' names (pointLabels.ts), the cut (cutLayer.ts), the lever rule
// (leverLayer.ts), the cooling mode's path (pathLayer.ts) and the α mode's caption
// (alphaCaption.ts).

import { axisBottom, axisLeft, scaleLinear, select } from "d3";
import { AXIS_LABELS, setAxisLabel } from "../axisLabels";
import {
  CUT_KNOB_R,
  fixedOffset,
  frameTopRight,
  LEVER_KNOB_R,
  MARGIN,
  TICK_SPACING,
  X_LABEL_INSET,
  xOf,
  xTicks,
  type PlotSize,
} from "../geometry";
import { attachPanel, fitSvg, placeYLabel } from "../panel";
import { RESIZE_MS, throttle } from "../schedule";
import { changed, labelsWait, type State, type Store } from "../state";
import { onResolutionChange } from "../dom";
import { onThemeChange } from "../theme";
import { createAlphaCaption } from "./alphaCaption";
import type { Box } from "../fieldLabels";
import { createCutLayer } from "./cutLayer";
import { createFieldsLayer } from "./fieldsLayer";
import { drawPointLabels } from "./pointLabels";
import { createLeverLayer } from "./leverLayer";
import { drawLines } from "./linesLayer";
import { createPathLayer } from "./pathLayer";

/**
 * A plot as a figure export (plan §9 phases 20–21) sees it: its SVG, and a redraw from a state
 * other than the store's, which the export uses to draw the α mode's system as the Δg^M mode
 * would show it, and then the store's state again. Given a `size`, it draws at that plot size,
 * the export's, and otherwise at the size the container last gave it.
 */
export interface PlotHandle {
  svg: SVGSVGElement;
  draw(state: Readonly<State>, size?: PlotSize): void;
}

/** The diagram's name in each mode. */
const DIAGRAM_LABELS: Record<State["mode"], string> = {
  dg: "T-X phase diagram with a horizontal cut",
  alpha: "T-X phase diagram",
  cool: "T-X phase diagram with a cooling path",
};

/** Builds the diagram inside `container` and keeps it in sync with `store`. */
export function createPhaseDiagram(container: HTMLElement, store: Store): PlotHandle {
  const root = select(container).classed("phase-diagram", true);
  const canvas = root.append("canvas").attr("class", "regions").attr("aria-hidden", "true");
  // A group, not an image: the children of role="img" are presentational, which would hide the
  // two sliders (the cut's handle and the lever's knob). Every other layer is aria-hidden.
  const svg = root
    .append("svg")
    .attr("role", "group")
    .attr("aria-label", "T-X phase diagram with a horizontal cut");
  const svgNode = svg.node() as SVGSVGElement;
  const plot = svg.append("g").attr("transform", `translate(${MARGIN.left},${MARGIN.top})`);
  const axes = svg.append("g").attr("class", "axes").attr("aria-hidden", "true");
  const xAxis = axes.append("g").attr("class", "axis x-axis");
  const yAxis = axes.append("g").attr("class", "axis y-axis");
  const xLabel = axes.append<SVGTextElement>("text").attr("class", "axis-label x-label");
  const yLabel = axes.append<SVGTextElement>("text").attr("class", "axis-label y-label");
  const nameA = axes.append("text").attr("class", "component-name").attr("data-end", "A");
  const nameB = axes.append("text").attr("class", "component-name").attr("data-end", "B");
  // Over the X axis, so that their background patches hide the guide lines beneath them.
  const values = axes.append("g").attr("class", "bold-values");
  const frame = plot.append("path").attr("class", "frame").attr("aria-hidden", "true");
  /** A layer of the plot that is graphics only, hidden from screen readers. */
  const layer = (cls: string) => plot.append("g").attr("class", cls).attr("aria-hidden", "true");
  const labelLayer = layer("field-labels");
  const lineLayers = {
    spinodals: layer("spinodals"),
    extensions: layer("extensions"),
    boundaries: layer("boundaries"),
    invariants: layer("invariants"),
  };
  // A line compound's name, on a patch that hides the lines beneath it.
  const compoundLabelLayer = layer("compound-labels");
  const pointLabelLayer = layer("point-labels");
  const points = layer("event-points");
  // Guide lines run from the cut down to the bottom of the SVG, where the slice panel's go on;
  // the metastable ones under the stable ones.
  const metastableGuides = layer("guides");
  const guides = layer("guides");
  const cutGroup = plot.append("g").attr("class", "cut");
  // The cooling mode's vertical line at X₀ (plan §9 phase 23), under the lever's tie line.
  const pathGroup = plot.append("g").attr("class", "cooling-path");
  // The lever rule (plan §4 item 7), over the cut; its knob is in a layer of its own at the top.
  const leverGroup = plot.append("g").attr("class", "lever");
  // The α mode's values, where the lever's summary line would be.
  const captionLayer = layer("alpha-caption");
  const metastableMarkers = layer("markers");
  const markers = layer("markers");
  // The cut's handle over the markers, which it would otherwise lie under at X = 1. Not
  // aria-hidden: the handle is a slider.
  const handleGroup = plot.append("g").attr("class", "cut-handle-layer");
  // The lever's knob over the cut's handle, so that it takes the pointer first.
  const leverKnobGroup = plot.append("g").attr("class", "lever-knob-layer");
  // The cooling point's knob, and X₀'s triangle under the X axis, at the top.
  const pathKnobGroup = plot.append("g").attr("class", "path-knob-layer");
  const x0HandleGroup = plot.append("g").attr("class", "x0-handle-layer");

  /** The plot size the container last gave, and the one the diagram last drew at. */
  let observed: PlotSize = { width: 0, height: 0 };
  let size: PlotSize = observed;
  const getSize = () => size;
  /** Whether the last draw was an export's, which fixes the field labels' grid. */
  let exporting = false;
  const fields = createFieldsLayer(container, canvas, labelLayer, compoundLabelLayer);
  const drawCut = createCutLayer(
    {
      cut: cutGroup,
      guides,
      metastableGuides,
      markers,
      metastableMarkers,
      handle: handleGroup,
      values,
    },
    svgNode,
    store,
    getSize,
  );
  const drawCaption = createAlphaCaption(captionLayer);
  const drawPath = createPathLayer(
    pathGroup,
    pathKnobGroup,
    x0HandleGroup,
    svgNode,
    store,
    getSize,
  );
  const drawLeverKnob = createLeverLayer(leverGroup, leverKnobGroup, svgNode, store, getSize);
  /**
   * Draws the lever rule and the cooling mode's path, and hides the cut's handle while the lever's
   * knob overlaps it at the cut's right end (styles/plots.css), until the knob moves away.
   */
  const drawLever = (state: Readonly<State>, size: PlotSize) => {
    drawLeverKnob(state, size);
    drawPath(state, size);
    const covered = state.showLever && size.width - xOf(state.X0, size) < CUT_KNOB_R + LEVER_KNOB_R;
    handleGroup.classed("covered", covered);
  };

  const drawAxes = ({ window, components, mode }: Readonly<State>) => {
    const x = scaleLinear().domain([0, 1]).range([0, size.width]);
    const y = scaleLinear().domain([window.Tmin, window.Tmax]).range([size.height, 0]);
    xAxis.attr("transform", `translate(${MARGIN.left},${MARGIN.top + size.height})`);
    // Tick marks only: the slice panel's top axis right under this one carries the numbers, so
    // the row under the diagram is left to the bold values (plan §4 item 1). The α and cooling
    // modes have neither, so the numbers go here (§9 phases 16 and 23).
    const ticks = fixedOffset(axisBottom(x), exporting)
      .tickValues(xTicks(size.width))
      .tickSizeOuter(0);
    xAxis.call(mode === "dg" ? ticks.tickFormat(() => "") : ticks);
    yAxis.attr("transform", `translate(${MARGIN.left},${MARGIN.top})`).call(
      fixedOffset(axisLeft(y), exporting)
        .ticks(Math.floor(size.height / TICK_SPACING))
        .tickFormat((v) => String(v))
        .tickSizeOuter(0),
    );
    const labelY = MARGIN.top + size.height + MARGIN.bottom - X_LABEL_INSET;
    xLabel.attr("x", MARGIN.left + size.width / 2).attr("y", labelY);
    setAxisLabel(xLabel.node() as SVGTextElement, AXIS_LABELS.X);
    // The component names under the two ends of the X axis.
    nameA.attr("x", MARGIN.left).attr("y", labelY).text(components.A);
    nameB
      .attr("x", MARGIN.left + size.width)
      .attr("y", labelY)
      .text(components.B);
    setAxisLabel(yLabel.node() as SVGTextElement, AXIS_LABELS.T);
    placeYLabel(yLabel.node()!, yAxis.node()!, size.height, MARGIN);
    values.attr("transform", `translate(${MARGIN.left},${MARGIN.top + size.height})`);
  };

  /** The α mode's caption's box, which the field labels keep clear of (plan §9 phase 19). */
  let captionBox: Box | null = null;

  /**
   * The field labels, which keep clear of the α mode's caption (`captionBox`), and the marked
   * points' names, which keep clear of the labels and the caption, each while the Labels button
   * shows it; a preview (plan §9 phase 15), or any diagram while the α knob moves, hides both
   * rather than leave them stale or flash them.
   */
  const drawLabelled = (state: Readonly<State>) => {
    const wait = labelsWait(state);
    const outlines =
      state.showFieldLabels && !wait ? fields.drawLabels(state, size, captionBox, exporting) : [];
    if (!state.showFieldLabels || wait) fields.clearLabels();
    if (state.showPointLabels && !wait)
      drawPointLabels(pointLabelLayer, state, size, outlines, captionBox);
    else pointLabelLayer.selectAll("*").remove();
  };

  /**
   * Draws every layer at `at`, or at the observed size. An export's draw (with `at`) leaves the
   * raster, which the export does not use, to the draw back.
   */
  const drawAll = (state: Readonly<State> = store.state, at?: PlotSize) => {
    size = at ?? observed;
    exporting = at !== undefined;
    svg.attr("aria-label", DIAGRAM_LABELS[state.mode]);
    fitSvg(svgNode, size, MARGIN);
    frame.attr("d", frameTopRight(size));
    if (!exporting) fields.paint(state, size);
    drawLines({ ...lineLayers, points }, state, size);
    captionBox = drawCaption(state, size);
    drawLabelled(state);
    drawAxes(state);
    drawCut(state, size);
    drawLever(state, size);
  };

  // Each part redraws for its own keys, so that one patch that changes two of them redraws both
  // (B20); `drawAll` redraws every part.
  const ALL: (keyof State)[] = ["diagram", "components", "mode"];
  const LABELLED: (keyof State)[] = ["alphaMoving", "showFieldLabels", "showPointLabels"];
  const CUT: (keyof State)[] = ["cut", "atCut", "metastableAtCut"];
  const LEVER: (keyof State)[] = [...CUT, "X0", "showLever", "cooling"];
  store.watch([...ALL, ...LABELLED, ...LEVER], (state, prev) => {
    if (size.width === 0) return;
    if (changed(state, prev, ALL)) return drawAll();
    if (changed(state, prev, LABELLED)) drawLabelled(state);
    if (changed(state, prev, CUT)) drawCut(state, size);
    if (changed(state, prev, LEVER)) drawLever(state, size);
  });

  // While the window is being resized, the raster and the labels are redone at most every
  // RESIZE_MS, and once more at the end; the slice panel keeps the same pace.
  const redraw = throttle(() => drawAll(), RESIZE_MS);
  attachPanel(container, store, (next) => {
    observed = next;
    redraw();
  });

  // The region colours come from CSS, so a theme change repaints the bitmap; so does a change of
  // screen density, which sets its resolution.
  const repaint = () => {
    if (size.width > 0) fields.paint(store.state, size);
  };
  onThemeChange(repaint);
  onResolutionChange(repaint);

  // The bold values, the field labels, the points' names and both plots' Y-axis labels
  // are placed from their measured text, so once Lato has loaded (it swaps in for a fallback font)
  // they are measured and placed again.
  void document.fonts?.ready.then(() => {
    if (size.width === 0) return;
    const state = store.state;
    drawAxes(state);
    captionBox = drawCaption(state, size);
    drawLabelled(state);
    drawCut(state, size);
    drawLever(state, size);
  });

  return { svg: svgNode, draw: (state, at) => drawAll(state, at) };
}
