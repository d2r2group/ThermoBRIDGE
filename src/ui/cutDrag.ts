// Dragging T and X₀ on the diagram (plan §1, §4.2), adapted from pTerrain's ui/cutDrag.ts: the
// cut line by its 44 px band or its handle and the cooling point by its line or knob
// (`attachTDrag`), and the lever's knob and the cooling mode's X₀ triangle (`attachX0Drag`), each
// stepped from the keyboard while it has focus, on the shared axis drag (axisDrag.ts).
// ThermoBRIDGE has one cut, at T*, and no axis swap.

import { tickStep } from "d3";
import { isCongruent, isInvariant, type DiagramEvent } from "../physics/events";
import type { PlotWindow } from "../physics/plotWindow";
import { attachAxisDrag } from "./axisDrag";
import { CUT_MAGNET_PX, TAt, X0_MAGNET_PX, yOf, type PlotSize } from "./geometry";
import type { Store } from "./state";

/**
 * The cut after pressing `key` on the handle, or null for a key that does not move it: arrows
 * step the cut by about a hundredth of the window (a round number of K), Page Up/Down take ten
 * steps, Home/End go to the window's ends. The store clamps the result into the window.
 */
export function cutAfterKey(key: string, T: number, window: PlotWindow): number | null {
  const step = tickStep(window.Tmin, window.Tmax, 100);
  const next: Record<string, number> = {
    ArrowUp: T + step,
    ArrowRight: T + step,
    ArrowDown: T - step,
    ArrowLeft: T - step,
    PageUp: T + 10 * step,
    PageDown: T - 10 * step,
    Home: window.Tmin,
    End: window.Tmax,
  };
  return Object.hasOwn(next, key) ? next[key]! : null;
}

/**
 * `T` pulled onto the nearest of `targets` (K) within `radius` px of it on a plot of `size` in
 * `window`, else `T` itself: the marked points' slight magnet for a drag of the cut.
 */
export function snapCut(
  T: number,
  targets: readonly number[],
  window: PlotWindow,
  size: PlotSize,
  radius: number,
): number {
  const y = yOf(T, window, size);
  let best = T;
  let bestD = radius;
  for (const t of targets) {
    const d = Math.abs(yOf(t, window, size) - y);
    if (d <= bestD) [best, bestD] = [t, d];
  }
  return best;
}

/**
 * `T` pulled onto the nearest of `targets` within `tolerance` of it, else `T` itself: in K, or
 * for an X₀ in mole fraction.
 */
export function snapT(T: number, targets: readonly number[], tolerance: number): number {
  let best = T;
  let bestD = tolerance;
  for (const t of targets) {
    const d = Math.abs(t - T);
    if (d <= bestD) [best, bestD] = [t, d];
  }
  return best;
}

/**
 * `X` pulled onto the nearest of `targets` within `radius` px of it along a width of `width` px
 * spanning 0 to 1, else `X` itself: the invariants' slight magnet for a drag of X₀.
 */
export function snapX(
  X: number,
  targets: readonly number[],
  width: number,
  radius: number,
): number {
  if (!(width > 0)) return X;
  return snapT(X, targets, radius / width);
}

/**
 * The compositions an X₀ drag is pulled onto: the three phases' of each invariant and those of the
 * congruent points inside the composition range, for the events with T in `window`.
 */
export function invariantXs(events: readonly DiagramEvent[], window: PlotWindow): number[] {
  return events
    .filter((e) => e.T >= window.Tmin && e.T <= window.Tmax)
    .filter((e) => isInvariant(e) || isCongruent(e))
    .flatMap((e) => e.points.map((p) => p.X))
    .filter((X) => X > 0 && X < 1);
}

/**
 * X₀ after pressing `key` on the knob, or null for a key that does not move it: arrows step it by
 * 0.01, Page Up/Down by 0.1, Home/End go to 0 and 1. The store clamps the result into [0, 1].
 */
export function x0AfterKey(key: string, X0: number): number | null {
  const step: Record<string, number> = {
    ArrowRight: 0.01,
    ArrowUp: 0.01,
    ArrowLeft: -0.01,
    ArrowDown: -0.01,
    PageUp: 0.1,
    PageDown: -0.1,
  };
  if (key === "Home") return 0;
  if (key === "End") return 1;
  if (!Object.hasOwn(step, key)) return null;
  // Rounded, so that steps from 0.5 land on 0.51 rather than 0.51000000000000001.
  return Math.round((X0 + step[key]!) * 1e6) / 1e6;
}

/** What differs between the T drags: the cut's and the cooling point's. */
export interface TDragOptions {
  /** The Ts (K) a drag is pulled slightly onto (`snapCut`). */
  snapTs: () => readonly number[];
  /** T after pressing `key`, or null for a key that does not move it. */
  keyStep: (key: string, T: number, window: PlotWindow) => number | null;
  /** The class `svg` has during a drag. */
  cls: string;
}

/**
 * Lets T (the store's `cut`) be dragged by `targets` inside `svg` and stepped from the keyboard
 * on `focus` (`attachAxisDrag`), with the offset in K, a drag pulled slightly onto `snapTs`.
 */
export function attachTDrag(
  svg: SVGSVGElement,
  targets: readonly SVGElement[],
  focus: SVGGElement,
  store: Store,
  size: () => PlotSize,
  { snapTs, keyStep, cls }: TDragOptions,
): void {
  attachAxisDrag({
    svg,
    targets,
    focus,
    axis: "y",
    toValue: (y) => TAt(y, store.state.window, size()),
    value: () => store.state.cut,
    keyStep: (key, T) => keyStep(key, T, store.state.window),
    onChange: (T) => store.setCut(T),
    snap: (T) => snapCut(T, snapTs(), store.state.window, size(), CUT_MAGNET_PX),
    draggingClass: cls,
  });
}

/**
 * Lets X₀ be dragged along the X axis by `el` inside `svg` and stepped from the keyboard on it
 * (`attachAxisDrag`, `x0AfterKey`), with the offset in X, a drag pulled slightly onto `snapXs`
 * if given (`snapX`); `onDrag` is told when a drag starts and ends.
 */
export function attachX0Drag(
  svg: SVGSVGElement,
  el: SVGGElement,
  store: Store,
  size: () => PlotSize,
  {
    cls,
    onDrag,
    snapXs,
  }: { cls: string; onDrag?: (dragging: boolean) => void; snapXs?: () => readonly number[] },
): void {
  attachAxisDrag({
    svg,
    targets: [el],
    focus: el,
    axis: "x",
    toValue: (x) => x / size().width,
    value: () => store.state.X0,
    keyStep: x0AfterKey,
    onChange: (X) => store.setX0(X),
    ...(snapXs ? { snap: (X: number) => snapX(X, snapXs(), size().width, X0_MAGNET_PX) } : {}),
    draggingClass: cls,
    ...(onDrag ? { onDrag } : {}),
  });
}
