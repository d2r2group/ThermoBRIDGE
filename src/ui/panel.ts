// Copied from pTerrain's ui/panel.ts.
//
// What the plots share: the metastable toggle's class and the plot size that follows the container
// (the phase diagram and the slice panel), the SVG sized to the plot area and its margins, and the
// cooling mode's panel handle and failure text. The Y axes are in axes.ts.

import { plotHeight, plotWidth, type PlotSize } from "./geometry";
import type { State, Store } from "./state";

/**
 * Keeps `container` in sync with the metastable toggle and its plot size with its width. The
 * toggle only sets a class that hides elements, so nothing is recomputed (plan §8 row 5).
 * `onResize` gets the new plot size whenever it changes, the first layout included.
 */
export function attachPanel(
  container: HTMLElement,
  store: Store,
  onResize: (size: PlotSize) => void,
): void {
  const showMetastable = () =>
    container.classList.toggle("hide-metastable", !store.state.showMetastable);
  showMetastable();
  store.watch(["showMetastable"], showMetastable);

  let size: PlotSize = { width: 0, height: 0 };
  new ResizeObserver(([entry]) => {
    // A hidden panel (the slice panel in the cooling mode, plan §9 phase 24) keeps its size.
    if (!entry || entry.contentRect.width === 0) return;
    const width = plotWidth(entry.contentRect.width);
    const height = plotHeight(width);
    if (width === size.width && height === size.height) return;
    size = { width, height };
    onResize(size);
  }).observe(container);
}

/** Sizes `svg` to a plot area of `size` inside `margin`. */
export function fitSvg(
  svg: SVGSVGElement,
  size: PlotSize,
  margin: { top: number; right: number; bottom: number; left: number },
): void {
  svg.setAttribute("width", String(size.width + margin.left + margin.right));
  svg.setAttribute("height", String(size.height + margin.top + margin.bottom));
}

/**
 * A panel that the cooling mode's layout sizes (coolingLayout.ts): the cooling curve and the
 * microstructure, each with its own geometry `G`.
 */
export interface PanelHandle<G> {
  svg: SVGSVGElement;
  /** Sets the panel's geometry and draws it. */
  resize(geometry: G): void;
  /** Draws `state`, at `geometry` (a figure export's) or the panel's own. */
  draw(state: Readonly<State>, geometry?: G): void;
}

/** What the cooling mode's panels say where the path of X₀ could not be computed. */
export const COOLING_FAILED = "The cooling path could not be computed";
