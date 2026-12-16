// Where the cooling mode's two panels sit (plan §9 phase 24, §4.2, §10.4 item 9), the cooling
// curve and the microstructure, in one box after the diagram (the slice panel is hidden in the
// mode):
// - *wide*, where the diagram keeps its plot width with both panels beside it: the curve right of
//   the diagram, on its T axis and plot height, then the microstructure, a square as tall as the
//   plot; the side column moves below the slider row;
// - *split*, narrower: both under the diagram, in the slice panel's place, half its width each,
//   the curve on a T axis of its own;
// - *stacked*, where that box would be under 320 px wide: the curve, then the microstructure.

import { createCoolingCurve, type CurveGeometry, type CurveHandle } from "./coolingCurve";
import { MARGIN, plotHeight, plotWidth, SLICE_MARGIN } from "./geometry";
import { createMicrostructure, type MicroGeometry, type MicroHandle } from "./microstructure";
import type { Store } from "./state";

export type CoolingLayout = "wide" | "split" | "stacked";

/** The layout and each panel's geometry. */
export interface CoolingSizes {
  layout: CoolingLayout;
  curve: CurveGeometry;
  micro: MicroGeometry;
}

/** The narrowest box that holds the two panels side by side, CSS px. */
export const SPLIT_MIN = 320;
/** The gap between the diagram's SVG and the panels beside it, CSS px. */
const WIDE_GAP = 8;
/** The curve's margins beside the diagram: its T axis is the diagram's, so no numbers. */
const WIDE_CURVE = { top: MARGIN.top, right: 16, bottom: MARGIN.bottom, left: 12 } as const;
/** The curve's margins under the diagram, on a T axis of its own, as the slice panel's left. */
const OWN_CURVE = { top: SLICE_MARGIN.top, right: 16, bottom: 28, left: MARGIN.left } as const;
/** The square's margins beside the curve. */
const MICRO_SIDE = { top: MARGIN.top, right: 8, bottom: 8, left: 8 } as const;
/** The key's widest line beside the diagram, beyond the square, CSS px. */
const KEY_ROOM = 0;

/**
 * The layout for a row `rowWidth` px wide whose plots would be `plotsWidth` px wide alone
 * (`--plots-width`, styles/layout.css), and the panels' geometry in it.
 */
export function coolingSizes(rowWidth: number, plotsWidth: number): CoolingSizes {
  const box = Math.floor(Math.min(plotsWidth, rowWidth));
  const width = plotWidth(box);
  const height = plotHeight(width);
  const curveWidth = Math.round(width / 2);
  const wide =
    box +
    WIDE_GAP +
    WIDE_CURVE.left +
    curveWidth +
    WIDE_CURVE.right +
    MICRO_SIDE.left +
    height +
    MICRO_SIDE.right +
    KEY_ROOM;
  if (rowWidth >= wide) {
    return {
      layout: "wide",
      curve: { width: curveWidth, height, margin: WIDE_CURVE, ownAxis: false },
      micro: { side: height, margin: MICRO_SIDE },
    };
  }
  if (box >= SPLIT_MIN) {
    const half = Math.floor(box / 2);
    const margin = { ...MICRO_SIDE, top: OWN_CURVE.top };
    return {
      layout: "split",
      curve: {
        width: Math.max(0, half - OWN_CURVE.left - OWN_CURVE.right),
        height,
        margin: OWN_CURVE,
        ownAxis: true,
      },
      micro: {
        side: Math.max(0, Math.min(height, box - half - margin.left - margin.right)),
        margin,
      },
    };
  }
  return {
    layout: "stacked",
    curve: {
      width: Math.max(0, box - OWN_CURVE.left - OWN_CURVE.right),
      height,
      margin: OWN_CURVE,
      ownAxis: true,
    },
    micro: {
      side: Math.max(0, Math.min(height, box - MARGIN.left - MICRO_SIDE.right)),
      margin: { ...MICRO_SIDE, left: MARGIN.left },
    },
  };
}

/** The two panels, for a figure export. */
export interface CoolingPanels {
  curve: CurveHandle;
  micro: MicroHandle;
}

/**
 * Builds the panels' box in `plots`, after the slice panel, and keeps their layout in step with
 * `row` (the plots' and the column's row) while the cooling mode is on: `row` gets
 * `data-cooling`, which styles/layout.css lays out by.
 */
export function createCoolingPanels(
  plots: HTMLElement,
  row: HTMLElement,
  store: Store,
): CoolingPanels {
  const box = document.createElement("div");
  box.className = "cooling-panels";
  const curveBox = document.createElement("div");
  curveBox.className = "cooling-box";
  const microBox = document.createElement("div");
  microBox.className = "micro-box";
  box.append(curveBox, microBox);
  plots.append(box);
  const curve = createCoolingCurve(curveBox, store);
  const micro = createMicrostructure(microBox, store);
  // The plots' width alone, which depends on the window's height as well as its width.
  const probe = document.createElement("div");
  probe.className = "plots-probe";
  probe.setAttribute("aria-hidden", "true");
  row.append(probe);

  let last = "";
  const update = () => {
    if (store.state.mode !== "cool") {
      delete row.dataset.cooling;
      last = "";
      return;
    }
    const sizes = coolingSizes(row.clientWidth, probe.getBoundingClientRect().width);
    row.dataset.cooling = sizes.layout;
    const key = JSON.stringify(sizes);
    if (key === last) return;
    last = key;
    curve.resize(sizes.curve);
    micro.resize(sizes.micro);
  };
  const observer = new ResizeObserver(update);
  observer.observe(row);
  observer.observe(probe);
  store.subscribe((state, prev) => {
    if (state.mode !== prev.mode) update();
  });
  update();
  return { curve, micro };
}
