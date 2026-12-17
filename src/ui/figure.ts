// The figure export (plan §9 phases 20–21): the two plots as SVG or PNG images in the light
// theme, built from the page's own SVGs. Three images: both plots together, and each plot on its
// own, redrawn to stand alone; for a series, three at each of its cuts. In the cooling mode (phase
// 24) four: the diagram, the cooling curve and the microstructure side by side, and each alone,
// at the cooling point or at each cut of a series. The plots are first drawn
// as the export shows them, at the plot size chosen in the menu (`Store.viewState`, `stateAtCut`),
// and drawn back afterwards. The diagram's fields are vector paths (fieldPaths.ts), not the
// screen's raster. Everything that touches the page runs in one synchronous task, so no frame
// shows the light theme, the other mode, another cut or the export's size.

import { MODE_INFO, type Mode } from "./modes";
import { axisBottom, scaleLinear, select } from "d3";
import { bands } from "../physics/boundaries";
import { fieldAreas } from "../physics/fieldAreas";
import type { Params } from "../physics/gibbs";
import type { CurveGeometry } from "./coolingCurve";
import { MICRO_SIDE, WIDE_CURVE, type CoolingPanels } from "./coolingLayout";
import { fieldPaths } from "./fieldPaths";
import type { MicroGeometry } from "./microstructure";
import type { PlotHandle } from "./diagram/phaseDiagram";
import { frameTopRight, MARGIN, SLICE_MARGIN, xTicks, type PlotSize } from "./geometry";
import { pngSide, withPhys } from "./png";
import { KIND_COLOURS, TWO_PHASE_KINDS, type RegionKind } from "./regions";
import { appendCheckerPatterns } from "./patterns";
import type { SliceHandle } from "./slicePanel";
import type { State } from "./state";

export type FigureFormat = "svg" | "png";

/**
 * The plot sizes the Figure menu offers, CSS px, the same for both plots and half as tall as wide
 * (§10.3 item 7), and the one chosen at first.
 */
export const PLOT_SIZES: readonly PlotSize[] = [
  { width: 360, height: 180 },
  { width: 540, height: 270 },
  { width: 720, height: 360 },
];
export const DEFAULT_PLOT_SIZE = PLOT_SIZES[2]!;

/** The plots and the page element whose `data-mode` the mode toggle sets (modeToggle.ts). */
export interface FigurePlots {
  app: HTMLElement;
  diagram: PlotHandle;
  slice: SliceHandle;
  cooling: CoolingPanels;
}

/** One image of the figure: its name's suffix ("", "-diagram" or "-slice") and its SVG. */
export interface FigureImage {
  suffix: string;
  svg: SVGSVGElement;
}

/** Room around what an image holds, CSS px. */
const PAD = 8;
/** The one font the images name, with a fallback (§10.2 item 4). */
const FONT = "Lato, sans-serif";

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * The properties inlined from the computed style. All are inherited, so an element writes only
 * those that differ from its parent's; `opacity` is not, so it is written when it is not 1.
 */
const INHERITED = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-opacity",
  "paint-order",
  "font-size",
  "font-weight",
  "font-style",
  "font-variant-numeric",
  "text-anchor",
  "dominant-baseline",
  "white-space",
  "visibility",
] as const;

/** Presentation attributes (d3's axes set some) that the inlined style replaces. */
const PRESENTATION = [...INHERITED, "opacity", "font-family"];

/**
 * The controls and their hit areas, which an image leaves out: the cooling mode's knob goes too,
 * the tie line marking the cooling point, but X₀'s triangle stays, marking X₀ on the axis.
 */
const INTERACTIVE =
  ".cut-handle, .cut-hit, .lever-knob, .path-hit, .path-knob, .x0-handle-target, .tick-hit";

/** A computed `url(...)` reference, which may carry the page's address, as `url(#id)`. */
function localUrl(value: string): string {
  return value.replace(/url\((["']?)[^)#]*#([^)"']+)\1\)/g, "url(#$2)");
}

/**
 * Inlines the computed style of every element under `root` (in the page, so the page's CSS
 * applies), drops the elements that are not displayed, and strips the classes, ids (but those of
 * what `<defs>` holds), roles, ARIA and data attributes, tab stops and `<title>` tooltips. An
 * element in `whole` (and `root`) writes every property, so that it can be moved under another
 * parent.
 */
function inlineStyles(root: SVGElement, whole: ReadonlySet<Element> = new Set()): void {
  const styles = new Map<Element, CSSStyleDeclaration>();
  const all = [root, ...root.querySelectorAll("*")];
  for (const el of all) styles.set(el, getComputedStyle(el));
  const written = new Map<Element, string>();
  for (const el of all) {
    const cs = styles.get(el)!;
    const inDefs = el.closest("defs") !== null;
    if (!inDefs && cs.display === "none") continue;
    const parent = el === root || whole.has(el) ? null : styles.get(el.parentElement!);
    const parts: string[] = [];
    for (const prop of INHERITED) {
      const value = localUrl(cs.getPropertyValue(prop));
      if (value && (!parent || parent.getPropertyValue(prop) !== cs.getPropertyValue(prop))) {
        parts.push(`${prop}:${value}`);
      }
    }
    if (cs.opacity !== "1") parts.push(`opacity:${cs.opacity}`);
    if (el === root || whole.has(el)) parts.push(`font-family:${FONT}`);
    written.set(el, parts.join(";"));
  }
  for (const el of all) {
    if (!el.isConnected || !root.contains(el)) continue;
    const style = written.get(el);
    if (style === undefined || el.tagName.toLowerCase() === "title") {
      el.remove();
      continue;
    }
    for (const name of [...el.getAttributeNames()]) {
      const keepId = name === "id" && el.closest("defs") !== null;
      if (
        (name === "id" && !keepId) ||
        name === "class" ||
        name === "role" ||
        name === "tabindex" ||
        name === "style" ||
        name.startsWith("aria-") ||
        name.startsWith("data-") ||
        PRESENTATION.includes(name)
      ) {
        el.removeAttribute(name);
      }
    }
    if (style) el.setAttribute("style", style);
  }
}

/** Where a clone waits in the page: out of sight, and out of the flow, so the page keeps its layout. */
const ASIDE = "position:absolute;left:-100000px;top:0";

/** A clone of `live` beside it in the page, out of sight, with the controls removed. */
function cloneBeside(live: SVGSVGElement): SVGSVGElement {
  const clone = live.cloneNode(true) as SVGSVGElement;
  for (const el of clone.querySelectorAll(INTERACTIVE)) el.remove();
  clone.style.cssText = ASIDE;
  clone.setAttribute("aria-hidden", "true");
  live.after(clone);
  return clone;
}

/** `inlineStyles` on a clone from `cloneBeside`, which stays out of the page's flow. */
function inlineClone(clone: SVGSVGElement, whole?: ReadonlySet<Element>): void {
  inlineStyles(clone, whole);
  clone.setAttribute("style", `${clone.getAttribute("style") ?? ""};${ASIDE}`);
}

/** The smallest box that holds both, or `b` alone where `a` is empty. */
function union(a: DOMRect | null, b: DOMRect): DOMRect {
  if (!a || a.width * a.height === 0) return b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return new DOMRect(x, y, Math.max(a.right, b.right) - x, Math.max(a.bottom, b.bottom) - y);
}

/**
 * The box of what `svg` shows, in its own user units. `getBBox` ignores clipping, and the slice
 * panel's curves run far past its g axis under their clip, so a clipped element counts only as
 * far as its clip's box, mapped into the SVG's units.
 */
function shownBox(svg: SVGSVGElement): DOMRect {
  const clipped = [...svg.querySelectorAll<SVGGraphicsElement>("[clip-path]")];
  const styles = clipped.map((el) => el.getAttribute("style"));
  for (const el of clipped) el.style.display = "none";
  // `getBBox` gives an SVGRect, which has no right or bottom in every browser.
  const { x, y, width, height } = svg.getBBox();
  let box: DOMRect | null = new DOMRect(x, y, width, height);
  clipped.forEach((el, k) => {
    const style = styles[k];
    if (style === null || style === undefined) el.removeAttribute("style");
    else el.setAttribute("style", style);
  });
  const toSvg = svg.getScreenCTM()?.inverse();
  for (const el of clipped) {
    const id = /url\(["']?#([^"')]+)/.exec(el.getAttribute("clip-path") ?? "")?.[1];
    const shape = id && svg.querySelector<SVGGraphicsElement>(`[id="${CSS.escape(id)}"] > *`);
    const at = el.getScreenCTM();
    if (!shape || !at || !toSvg) continue;
    const own = el.getBBox();
    const clip = shape.getBBox();
    const x0 = Math.max(own.x, clip.x);
    const y0 = Math.max(own.y, clip.y);
    const x1 = Math.min(own.x + own.width, clip.x + clip.width);
    const y1 = Math.min(own.y + own.height, clip.y + clip.height);
    if (x1 <= x0 || y1 <= y0) continue;
    const m = toSvg.multiply(at);
    const corners = [
      new DOMPoint(x0, y0).matrixTransform(m),
      new DOMPoint(x1, y1).matrixTransform(m),
    ];
    const [a, b] = corners as [DOMPoint, DOMPoint];
    box = union(
      box,
      new DOMRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)),
    );
  }
  return box;
}

/** The box of what `svg` shows (`shownBox`), padded by PAD. */
function paddedBox(svg: SVGSVGElement): DOMRect {
  const b = shownBox(svg);
  return new DOMRect(b.x - PAD, b.y - PAD, b.width + 2 * PAD, b.height + 2 * PAD);
}

/** Sizes `svg` to `box`, its own user units being CSS px. */
function fitTo(svg: SVGSVGElement, box: DOMRect): void {
  svg.setAttribute("viewBox", `${box.x} ${box.y} ${box.width} ${box.height}`);
  svg.setAttribute("width", String(Math.ceil(box.width)));
  svg.setAttribute("height", String(Math.ceil(box.height)));
  svg.removeAttribute("style");
}

/** A clone placed in a figure: at (x, y), with its padded box (`paddedBox`) measured in the page. */
interface Placed {
  svg: SVGSVGElement;
  x: number;
  y: number;
  box: DOMRect;
}

/** One SVG of the clones `pieces`, each at its place, sized to what they show together. */
function assemble(pieces: readonly Placed[]): SVGSVGElement {
  const whole = document.createElementNS(SVG_NS, "svg");
  let box: DOMRect | null = null;
  for (const { svg, x, y, box: b } of pieces) {
    box = union(box, new DOMRect(x + b.x, y + b.y, b.width, b.height));
    svg.removeAttribute("style");
    svg.setAttribute("x", String(x));
    svg.setAttribute("y", String(y));
    svg.setAttribute("overflow", "visible");
    whole.append(svg);
  }
  standAlone(whole, box!);
  return whole;
}

/** Sizes an image to `box` (`fitTo`) and gives it the page's font, for a file of its own. */
function standAlone(svg: SVGSVGElement, box: DOMRect): void {
  fitTo(svg, box);
  svg.setAttribute("style", `font-family:${FONT}`);
}

/**
 * Runs `run` with the page as a figure export draws it: in the light theme and showing `mode`'s
 * parts (`#app[data-mode]`), the clones `run` leaves in `pieces` removed afterwards; then puts
 * the theme and the mode back and calls `redraw`, after the theme, so that the bitmap is painted in
 * the page's colours.
 */
function withExportPage<T>(
  app: HTMLElement,
  mode: Mode,
  run: (pieces: SVGSVGElement[]) => T,
  redraw: () => void,
): T {
  const html = document.documentElement;
  const theme = html.getAttribute("data-theme");
  const was = app.dataset.mode;
  const pieces: SVGSVGElement[] = [];
  try {
    if (was !== mode) app.dataset.mode = mode;
    html.removeAttribute("data-theme");
    return run(pieces);
  } finally {
    for (const p of pieces) if (p.isConnected) p.remove();
    if (theme === null) html.removeAttribute("data-theme");
    else html.setAttribute("data-theme", theme);
    if (was === undefined) delete app.dataset.mode;
    else app.dataset.mode = was;
    redraw();
  }
}

/**
 * The diagram's field paths at `size` for the views of a figure, which share one system and so
 * its fields, from the scan the lines come from.
 */
function viewFields(
  views: readonly Readonly<State>[],
  current: Readonly<State>,
  size: PlotSize,
): FieldPaths {
  const { scan } = (views[0] ?? current).diagram;
  return fieldPaths(fieldAreas(bands(scan)), scan.window, size);
}

/** The prefix of the field patterns' ids in an image. */
const FIELD_PATTERN = "field";

/** The diagram's fields as one path per kind, in plot-area px (fieldPaths.ts). */
type FieldPaths = { kind: RegionKind; d: string }[];

/**
 * Puts the diagram's fields at the bottom of `clone`: a group at the plot area's corner, at the
 * region opacity, with one path per kind, in the phase's colour or its checkerboard pattern,
 * appended to the clone's `<defs>`. Its fills and opacity are the page's custom properties, set
 * through `style`, which `inlineClone` then resolves in the light theme.
 */
function prependFields(clone: SVGSVGElement, paths: FieldPaths): void {
  const defs = document.createElementNS(SVG_NS, "defs");
  appendCheckerPatterns(select(defs), FIELD_PATTERN);
  const group = document.createElementNS(SVG_NS, "g");
  group.setAttribute("transform", `translate(${MARGIN.left},${MARGIN.top})`);
  group.style.opacity = "var(--region-opacity)";
  for (const { kind, d } of paths) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    path.style.fill = TWO_PHASE_KINDS.includes(kind)
      ? `url(#${FIELD_PATTERN}-${kind})`
      : `var(${KIND_COLOURS[kind][0]})`;
    path.style.stroke = "none";
    group.append(path);
  }
  clone.prepend(defs, group);
}

/** The bottom of an element's box in its parent's units: its translate plus its box's bottom. */
function bottomOf(el: SVGGraphicsElement): number {
  const b = el.getBBox();
  const m = /translate\(\s*[-\d.e]+[ ,]+([-\d.e]+)\s*\)/.exec(el.getAttribute("transform") ?? "");
  return (m ? Number(m[1]) : 0) + b.y + b.height;
}

/** Draws the ticked X axis with its numbers into `axis` (d3's `axisBottom`) on the plot's scale. */
function drawXAxis(axis: SVGGElement, size: PlotSize, y: number, left: number): void {
  const x = scaleLinear().domain([0, 1]).range([0, size.width]);
  select(axis)
    .attr("transform", `translate(${left},${y})`)
    .call(axisBottom(x).offset(0).tickValues(xTicks(size.width)).tickSizeOuter(0));
}

/** The X-axis label's and the component names' baseline gap under what is above them, CSS px. */
const LABEL_GAP = 15;

/**
 * The three images of what the plots now show: both plots together (the diagram's top at y 0,
 * the slice panel's at `offset`), the diagram alone and the slice panel alone, with the field
 * paths `fields` under the diagram. The clones wait in the page until `pieces` are removed.
 */
function capture(
  plots: FigurePlots,
  size: PlotSize,
  offset: number,
  fields: FieldPaths,
  pieces: SVGSVGElement[],
): FigureImage[] {
  const { diagram, slice } = plots;
  // Both plots together.
  const fullDiagram = cloneBeside(diagram.svg);
  const fullSlice = cloneBeside(slice.svg);
  pieces.push(fullDiagram, fullSlice);
  prependFields(fullDiagram, fields);
  // What the slice panel alone takes from the diagram, styled to stand under any parent.
  const boldValues = fullDiagram.querySelector(".bold-values")!;
  const xLabels = [...fullDiagram.querySelectorAll(".x-label, .component-name")];
  inlineClone(fullDiagram, new Set([boldValues, ...xLabels]));
  inlineClone(fullSlice);

  // The diagram alone: no guide lines or bold values, and the X axis with its numbers.
  const lone = cloneBeside(diagram.svg);
  pieces.push(lone);
  prependFields(lone, fields);
  for (const el of lone.querySelectorAll(".guides, .guide, .bold-values")) el.remove();
  const axisY = MARGIN.top + size.height;
  const loneAxis = lone.querySelector<SVGGElement>(".x-axis")!;
  drawXAxis(loneAxis, size, axisY, MARGIN.left);
  const lowest = bottomOf(loneAxis) + LABEL_GAP;
  for (const el of lone.querySelectorAll(".x-label, .component-name")) {
    if (Number(el.getAttribute("y")) < lowest) el.setAttribute("y", String(lowest));
  }
  inlineClone(lone);

  // The slice panel alone: no guide lines, and the X axis at the bottom with its numbers, the
  // bold values under them and the X-axis label under those.
  const loneSlice = cloneBeside(slice.svg);
  pieces.push(loneSlice);
  for (const el of loneSlice.querySelectorAll(".guides, .guide")) el.remove();
  const sliceAxisY = SLICE_MARGIN.top + size.height;
  const sliceAxis = loneSlice.querySelector<SVGGElement>(".x-axis")!;
  drawXAxis(sliceAxis, size, sliceAxisY, SLICE_MARGIN.left);
  loneSlice.querySelector(".frame")?.setAttribute("d", frameTopRight(size));
  inlineClone(loneSlice);
  const axes = loneSlice.querySelector<SVGGElement>(":scope > g:last-of-type") ?? loneSlice;
  let below = bottomOf(sliceAxis);
  // The values' ticks are left out: under the numbers they would point at nothing.
  const bold = boldValues.cloneNode(true) as SVGGElement;
  for (const tick of bold.querySelectorAll("line")) tick.remove();
  axes.append(bold);
  bold.setAttribute("transform", `translate(${SLICE_MARGIN.left},${below - 4})`);
  if (bold.getBBox().height > 0) below = bottomOf(bold);
  for (const el of xLabels) {
    const label = el.cloneNode(true) as SVGTextElement;
    axes.append(label);
    label.setAttribute("y", String(below + LABEL_GAP));
  }

  // The boxes are measured while the clones are in the page.
  const boxes = new Map([fullDiagram, fullSlice, lone, loneSlice].map((p) => [p, paddedBox(p)]));
  const whole = assemble([
    { svg: fullDiagram, x: 0, y: 0, box: boxes.get(fullDiagram)! },
    { svg: fullSlice, x: 0, y: offset, box: boxes.get(fullSlice)! },
  ]);
  standAlone(lone, boxes.get(lone)!);
  standAlone(loneSlice, boxes.get(loneSlice)!);
  return [
    { suffix: "", svg: whole },
    { suffix: "-diagram", svg: lone },
    { suffix: "-slice", svg: loneSlice },
  ];
}

/**
 * The three images of the figure for each of `views`, in the light theme, at the plot size
 * `size`. The views are states of one system in the Δg^M mode: the store's own, the Δg^M mode's
 * view of the α mode's system, or those at the cuts of a series. Each is drawn into the plots at
 * `size` for the export, and `current` is drawn back afterwards at the plots' own size.
 */
export function buildFigures(
  plots: FigurePlots,
  views: readonly Readonly<State>[],
  current: Readonly<State>,
  size: PlotSize,
): FigureImage[][] {
  const { app, diagram, slice } = plots;
  // The α and cooling modes hide the slice panel (styles/layout.css), which the export shows;
  // they leave it as it last drew it, and the Δg^M mode shows `current`.
  const sliceWas = MODE_INFO[current.mode].hasSlice ? current : slice.drawn();
  return withExportPage(
    app,
    "dg",
    (pieces) => {
      // The two plots are stacked with no gap (main.ts), so the slice panel starts under the
      // diagram's SVG, computed rather than read from the page.
      const offset = MARGIN.top + size.height + MARGIN.bottom;
      const fields = viewFields(views, current, size);
      return views.map((view) => {
        diagram.draw(view, size);
        slice.draw(view, size);
        return capture(plots, size, offset, fields, pieces);
      });
    },
    () => {
      diagram.draw(current);
      slice.draw(sliceWas);
    },
  );
}

/**
 * The cooling curve's geometry in an export: as tall as the diagram and half as wide, as beside
 * it on the page (coolingLayout.ts), but on a T axis of its own.
 */
function exportCurve(size: PlotSize): CurveGeometry {
  return {
    width: Math.round(size.width / 2),
    height: size.height,
    margin: { ...WIDE_CURVE, left: MARGIN.left },
    ownAxis: true,
  };
}

/** The microstructure's geometry in an export: a square as tall as the diagram's plot. */
function exportMicro(size: PlotSize): MicroGeometry {
  return { side: size.height, margin: MICRO_SIDE };
}

/**
 * The cooling mode's four images of what the panels now show (plan §9 phase 24): the diagram,
 * the curve and the microstructure side by side, their plot areas' tops level, and each alone.
 */
function captureCooling(
  plots: FigurePlots,
  fields: FieldPaths,
  pieces: SVGSVGElement[],
): FigureImage[] {
  const live = [plots.diagram.svg, plots.cooling.curve.svg, plots.cooling.micro.svg];
  const clone = (svg: SVGSVGElement, withFields: boolean) => {
    const c = cloneBeside(svg);
    pieces.push(c);
    if (withFields) prependFields(c, fields);
    inlineClone(c);
    return c;
  };
  const together = live.map((svg, k) => clone(svg, k === 0));
  const alone = live.map((svg, k) => clone(svg, k === 0));
  const boxes = new Map([...together, ...alone].map((p) => [p, paddedBox(p)]));
  let x = 0;
  const whole = assemble(
    together.map((svg, k) => {
      const placed = { svg, x, y: 0, box: boxes.get(svg)! };
      x += Number(live[k]!.getAttribute("width"));
      return placed;
    }),
  );
  for (const piece of alone) standAlone(piece, boxes.get(piece)!);
  const [diagram, curve, micro] = alone as [SVGSVGElement, SVGSVGElement, SVGSVGElement];
  return [
    { suffix: "", svg: whole },
    { suffix: "-diagram", svg: diagram },
    { suffix: "-curve", svg: curve },
    { suffix: "-microstructure", svg: micro },
  ];
}

/**
 * The cooling mode's images for each of `views` (plan §9 phase 24), states of one system in the
 * cooling mode, in the light theme: the diagram at the plot size `size`, the cooling curve as
 * tall and half as wide, the microstructure a square as tall. `current` is drawn back afterwards.
 */
export function buildCoolingFigures(
  plots: FigurePlots,
  views: readonly Readonly<State>[],
  current: Readonly<State>,
  size: PlotSize,
): FigureImage[][] {
  const { app, diagram, cooling } = plots;
  return withExportPage(
    app,
    "cool",
    (pieces) => {
      const fields = viewFields(views, current, size);
      return views.map((view) => {
        diagram.draw(view, size);
        cooling.curve.draw(view, exportCurve(size));
        cooling.micro.draw(view, exportMicro(size));
        return captureCooling(plots, fields, pieces);
      });
    },
    () => {
      diagram.draw(current);
      cooling.curve.draw(current);
      cooling.micro.draw(current);
    },
  );
}

/** A comment's text: XML comments may not hold `--`. */
const commentText = (text: string) => ` ${text.replace(/-{2,}/g, (m) => m.split("").join(" "))} `;

/** The system's numbers for an image's comment. */
function describeParams(p: Params): string {
  const parts = [
    `T_m,A = ${p.TmA} K`,
    `T_m,B = ${p.TmB} K`,
    `Δs_A = ${p.dsA} J/(mol K)`,
    `Δs_B = ${p.dsB} J/(mol K)`,
    `α_l = ${p.alphaL} kJ/mol`,
    `α_s = ${p.alphaS} kJ/mol`,
  ];
  const c = p.compound;
  if (c) {
    parts.push(
      `compound X_c = ${c.Xc}, Δh_f = ${c.dhf} kJ/mol, Δs_f = ${c.dsf} J/(mol K), ` +
        (c.width === "line" ? "line" : `α_γ = ${c.alphaG} kJ/mol`),
    );
  }
  return parts.join(", ");
}

/** Gives `svg` its `<title>` and a comment with the app, the system, the link and the date. */
export function addMetadata(
  svg: SVGSVGElement,
  name: string,
  params: Params,
  link: string,
  date = new Date(),
): void {
  const title = document.createElementNS(SVG_NS, "title");
  title.textContent = name;
  const note = document.createComment(
    commentText(
      `ThermoBRIDGE figure of ${name}. ${describeParams(params)}. Link: ${link}. ` +
        `Exported ${date.toISOString().slice(0, 10)}.`,
    ),
  );
  svg.prepend(title, note);
}

/** `svg` as an SVG file's text. */
export function svgText(svg: SVGSVGElement): string {
  svg.setAttribute("xmlns", SVG_NS);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}\n`;
}

/**
 * `svg` drawn at `dpi` (`dpi / 96` px per CSS px, so that it prints at the SVG's size) over the
 * light background, as PNG bytes whose `pHYs` chunk records the DPI. The SVG drawn embeds Lato; the
 * one passed in is left as it is.
 */
export async function pngOf(
  svg: SVGSVGElement,
  dpi: number,
  background = "#ffffff",
): Promise<Uint8Array> {
  const { FONT_FACES } = await import("./figureFonts");
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const style = document.createElementNS(SVG_NS, "style");
  style.textContent = FONT_FACES;
  copy.prepend(style);
  const width = Number(copy.getAttribute("width"));
  const height = Number(copy.getAttribute("height"));
  const url = URL.createObjectURL(new Blob([svgText(copy)], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = pngSide(width, dpi);
    canvas.height = pngSide(height, dpi);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2D canvas for the PNG");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    if (!blob) throw new Error("the PNG could not be encoded");
    return withPhys(new Uint8Array(await blob.arrayBuffer()), dpi);
  } finally {
    URL.revokeObjectURL(url);
  }
}
