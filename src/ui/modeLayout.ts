// The side-column layout the α and cooling modes share (alphaPad.ts, coolingLayout.ts): while its
// mode is on, a mode measures the row, the plots' width alone, the room for a plot area's height
// and the widest the diagram goes (plotsProbe.ts), chooses where its panels sit, writes that to
// the row, and resizes the panels when their geometry changes. Resizes are throttled as the
// diagram's and the slice panel's are; outside the mode nothing is measured or drawn.

import { plotsProbes } from "./plotsProbe";
import { RESIZE_MS, throttle } from "./schedule";
import type { Mode, Store } from "./state";

/** What the probes measure, CSS px. */
export interface RowRoom {
  /** The row's width. */
  row: number;
  /** The plots' width alone (`--plots-width`). */
  plots: number;
  /** The tallest plot area that keeps the diagram in the window, without a slider row under it. */
  height: number;
  /** The widest the diagram goes (`--plots-max`). */
  max: number;
}

/** A mode's part in the layout. */
export interface ModeLayoutParts<S, G> {
  /** Where the mode's panels sit in `room`. Pure. */
  sizes(room: RowRoom): S;
  /**
   * Writes `sizes` to the row (data attribute, CSS variables), on every update in the mode, and
   * returns the panels' geometry, or null where there is none to draw yet.
   */
  apply(sizes: S): G | null;
  /** Resizes the panels, only when their geometry has changed. */
  resize(geometry: G): void;
  /** Takes the layout off the row when the mode is left. */
  clear(): void;
  /** More elements whose size changes the layout, beside the row and its probes. */
  observe?: readonly Element[];
}

/**
 * Keeps `row`'s layout for `mode` in step with the row, its probes and `parts.observe` while the
 * mode is on, and clears it once when the mode is left.
 */
export function attachModeLayout<S, G>(
  row: HTMLElement,
  store: Store,
  mode: Mode,
  parts: ModeLayoutParts<S, G>,
): void {
  const { probe, room, max } = plotsProbes(row);
  // The panels' geometry as last drawn, as JSON; null while the mode is off or none was drawn.
  let last: string | null = null;
  // Whether `apply` has written to the row since the mode came on, even without a geometry, so
  // that leaving the mode clears it.
  let applied = false;
  const update = () => {
    if (store.state.mode !== mode) {
      if (applied) parts.clear();
      [last, applied] = [null, false];
      return;
    }
    applied = true;
    const geometry = parts.apply(
      parts.sizes({
        row: row.clientWidth,
        plots: probe.getBoundingClientRect().width,
        height: room.getBoundingClientRect().height,
        max: max.getBoundingClientRect().width,
      }),
    );
    if (geometry === null) return;
    const key = JSON.stringify(geometry);
    if (key === last) return;
    last = key;
    parts.resize(geometry);
  };
  const throttled = throttle(update, RESIZE_MS);
  const observer = new ResizeObserver(throttled);
  for (const el of [row, probe, room, max, ...(parts.observe ?? [])]) observer.observe(el);
  store.watch(["mode"], update);
  update();
}
