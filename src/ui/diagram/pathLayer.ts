// The cooling mode's path on the diagram (plan §9 phase 23): a vertical line at X₀ across the
// window in the cut's colour, solid above the cooling point's T and dotted below, with a 44 px hit
// band; the cooling point's knob at T, with the cut's knob and grip; and a small triangle under
// the X axis at X₀. Dragging the line or the knob moves T only, never X₀ (§10.4 item 11), pulled
// onto each path event's T as the cut is onto the marked points; ↑↓ on the knob step it, Home and
// End go to the window's top and bottom. X₀ moves only with the triangle, dragged sideways or
// stepped with ←→, and with the slider row's X₀ (coolingControls.ts). The tie line at T is the
// lever layer's (leverLayer.ts), which the cooling mode always draws.

import { tickStep } from "d3";
import type { PlotWindow } from "../../physics/plotWindow";
import { attachAxisDrag } from "../axisDrag";
import { snapCut } from "../cutDrag";
import { formatTemperature } from "../format";
import { CUT_KNOB_R, CUT_MAGNET_PX, HIT_BAND, TAt, xOf, yOf, type PlotSize } from "../geometry";
import { HANDLE_GRIP } from "../icons";
import type { Layer } from "../marks";
import { x0AfterKey } from "./leverLayer";
import type { State, Store } from "../state";

/** The X₀ triangle's height and half its base, CSS px: its tip on the X axis, pointing up. */
const X0_MARK = { height: 9, half: 6 } as const;

/**
 * The cooling point's T after pressing `key` on its knob, or null for a key that does not move it:
 * ↑↓ step it by about a hundredth of the window (a round number of K), Page Up/Down by ten steps,
 * Home goes to the window's top, where the cooling starts, and End to its bottom. ←→ do nothing:
 * the knob never moves X₀. The store clamps the result into the window.
 */
export function coolingAfterKey(key: string, T: number, window: PlotWindow): number | null {
  const step = tickStep(window.Tmin, window.Tmax, 100);
  const next: Record<string, number> = {
    ArrowUp: T + step,
    ArrowDown: T - step,
    PageUp: T + 10 * step,
    PageDown: T - 10 * step,
    Home: window.Tmax,
    End: window.Tmin,
  };
  return Object.hasOwn(next, key) ? next[key]! : null;
}

/**
 * Builds the path in `group`, its knob in `knobLayer` (over the other layers, so that it takes the
 * pointer first) and the X₀ triangle in `axisLayer`, and lets them be dragged in `svg`; returns
 * the drawer, which draws nothing outside the cooling mode.
 */
export function createPathLayer(
  group: Layer,
  knobLayer: Layer,
  axisLayer: Layer,
  svg: SVGSVGElement,
  store: Store,
  size: () => PlotSize,
): (state: Readonly<State>, size: PlotSize) => void {
  const above = group.append("line").attr("class", "path-line above").attr("aria-hidden", "true");
  const below = group.append("line").attr("class", "path-line below").attr("aria-hidden", "true");
  const hit = group
    .append("line")
    .attr("class", "path-hit")
    .attr("stroke-width", HIT_BAND)
    .attr("aria-hidden", "true");
  const knob = knobLayer
    .append("g")
    .attr("class", "path-knob")
    .attr("role", "slider")
    .attr("tabindex", 0)
    .attr("aria-orientation", "vertical")
    .attr("aria-label", "Cooling point, T (K)");
  knob
    .append("circle")
    .attr("class", "path-knob-target")
    .attr("r", HIT_BAND / 2);
  const face = knob.append("g").attr("class", "path-knob-face");
  face.append("circle").attr("class", "path-knob-dot").attr("r", CUT_KNOB_R);
  face.append("path").attr("class", "path-knob-grip").attr("d", HANDLE_GRIP);

  const x0Handle = axisLayer
    .append("g")
    .attr("class", "x0-handle")
    .attr("role", "slider")
    .attr("tabindex", 0)
    .attr("aria-orientation", "horizontal")
    .attr("aria-label", "Overall composition X₀")
    .attr("aria-valuemin", 0)
    .attr("aria-valuemax", 1);
  // A finger-sized target (plan §4.2), centred under the triangle so that it stays off the plot.
  x0Handle
    .append("rect")
    .attr("class", "x0-handle-target")
    .attr("x", -HIT_BAND / 2)
    .attr("y", -4)
    .attr("width", HIT_BAND)
    .attr("height", HIT_BAND);
  x0Handle
    .append("path")
    .attr("class", "x0-handle-mark")
    .attr("d", `M0,0L${X0_MARK.half},${X0_MARK.height}H${-X0_MARK.half}Z`);

  attachAxisDrag({
    svg,
    targets: [hit.node() as SVGLineElement, knob.node() as SVGGElement],
    focus: knob.node() as SVGGElement,
    axis: "y",
    toValue: (y) => TAt(y, store.state.window, size()),
    value: () => store.state.cut,
    keyStep: (key, T) => coolingAfterKey(key, T, store.state.window),
    onChange: (T) => store.setCut(T),
    snap: (T) =>
      snapCut(
        T,
        (store.state.cooling?.path.events ?? []).map((e) => e.T),
        store.state.window,
        size(),
        CUT_MAGNET_PX,
      ),
    draggingClass: "path-dragging",
  });
  attachAxisDrag({
    svg,
    targets: [x0Handle.node() as SVGGElement],
    focus: x0Handle.node() as SVGGElement,
    axis: "x",
    toValue: (x) => x / size().width,
    value: () => store.state.X0,
    keyStep: x0AfterKey,
    onChange: (X) => store.setX0(X),
    draggingClass: "x0-dragging",
    onDrag: (dragging) => store.setX0Moving(dragging),
  });

  return (state, size) => {
    const on = state.mode === "cool";
    for (const g of [group, knobLayer, axisLayer]) g.attr("display", on ? null : "none");
    if (!on) return;
    const { window, cut: T, X0 } = state;
    const x = xOf(X0, size);
    const y = yOf(T, window, size);
    above.attr("x1", x).attr("x2", x).attr("y1", 0).attr("y2", y);
    below.attr("x1", x).attr("x2", x).attr("y1", y).attr("y2", size.height);
    hit.attr("x1", x).attr("x2", x).attr("y1", 0).attr("y2", size.height);
    knob
      .attr("transform", `translate(${x},${y})`)
      .attr("aria-valuemin", window.Tmin)
      .attr("aria-valuemax", window.Tmax)
      .attr("aria-valuenow", T)
      .attr("aria-valuetext", formatTemperature(T));
    x0Handle
      .attr("transform", `translate(${x},${size.height})`)
      .attr("aria-valuenow", X0)
      .attr("aria-valuetext", X0.toFixed(3));
  };
}
