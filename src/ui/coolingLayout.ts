// Where the cooling mode's two panels sit (plan §9 phase 24, §4.2, §10.4 item 9), the cooling
// curve and the microstructure, in one box after the diagram (the slice panel is hidden in the
// mode):
// - *wide*, where both panels fit beside the diagram at its plot width: the curve right of the
//   diagram, on its T axis and plot height, then the microstructure, a square as tall as the
//   plot; the side column moves below the slider row. With the slice panel gone the diagram then
//   grows, up to --plots-max, until the three fill the row or its plot area the window's height;
// - *split*, narrower: both under the diagram, in the slice panel's place, the square (at most
//   half the width) ending where the diagram's plot area does and the curve, on a T axis of its
//   own, as tall, filling the rest;
// - *stacked*, where that box would be under 320 px wide: the curve, then the microstructure,
//   both as wide as the diagram's plot area.

import { createCoolingCurve, type CurveGeometry } from "./coolingCurve";
import {
  MARGIN,
  plotHeight,
  plotWidth,
  SLICE_MARGIN,
  WIDE_GAP,
  WIDE_MAX,
  widestBox,
} from "./geometry";
import { createMicrostructure, type MicroGeometry } from "./microstructure";
import type { PanelHandle } from "./panel";
import { attachModeLayout } from "./modeLayout";
import type { Store } from "./state";

export type CoolingLayout = "wide" | "split" | "stacked";

/** The layout and each panel's geometry. */
export interface CoolingSizes {
  layout: CoolingLayout;
  /** The diagram's width, CSS px. */
  box: number;
  curve: CurveGeometry;
  micro: MicroGeometry;
}

/** The narrowest box that holds the two panels side by side, CSS px. */
export const SPLIT_MIN = 320;
/** The slider row under the diagram in the wide layout, which the room probe leaves out, CSS px. */
const COOLING_ROW = 52;
/** The curve's margins beside the diagram: its T axis is the diagram's, so no numbers. */
export const WIDE_CURVE = { top: MARGIN.top, right: 16, bottom: MARGIN.bottom, left: 12 } as const;
/** The curve's margins under the diagram, on a T axis of its own, as the slice panel's left. */
const OWN_CURVE = { top: SLICE_MARGIN.top, right: 16, bottom: 28, left: MARGIN.left } as const;
/** The square's margins beside the curve. */
export const MICRO_SIDE = { top: MARGIN.top, right: 8, bottom: 8, left: 8 } as const;

/** The row width the wide layout takes with the diagram `box` px wide. */
function wideWidth(box: number): number {
  const width = plotWidth(box);
  return (
    box +
    WIDE_GAP +
    WIDE_CURVE.left +
    Math.round(width / 2) +
    WIDE_CURVE.right +
    MICRO_SIDE.left +
    plotHeight(width) +
    MICRO_SIDE.right
  );
}

/**
 * The layout for a row `rowWidth` px wide whose plots would be `plotsWidth` px wide alone
 * (`--plots-width`, styles/layout.css), and the panels' geometry in it. `heightRoom` is the
 * tallest plot area that keeps the diagram and the slider row in the window, and `wideMax` the
 * widest the diagram goes (`--plots-max`).
 */
export function coolingSizes(
  rowWidth: number,
  plotsWidth: number,
  heightRoom = Infinity,
  wideMax = WIDE_MAX,
): CoolingSizes {
  const box = Math.floor(Math.min(plotsWidth, rowWidth));
  const width = plotWidth(box);
  const height = plotHeight(width);
  if (rowWidth >= wideWidth(box)) {
    // The widest diagram whose row fits and plot area is not taller than the room (or than at
    // `box`, if that is taller already); wideWidth grows with it.
    const tallest = Math.max(heightRoom, height);
    const fits = (w: number) => wideWidth(w) <= rowWidth && plotHeight(plotWidth(w)) <= tallest;
    const grownBox = widestBox(box, fits, wideMax);
    const grown = plotWidth(grownBox);
    const side = plotHeight(grown);
    return {
      layout: "wide",
      box: grownBox,
      curve: { width: Math.round(grown / 2), height: side, margin: WIDE_CURVE, ownAxis: false },
      micro: { side, margin: MICRO_SIDE },
    };
  }
  if (box >= SPLIT_MIN) {
    // The square at most half the box, its right edge on the diagram's plot area's; the curve
    // takes the rest, as tall as the square.
    const half = Math.floor(box / 2);
    const margin = { ...MICRO_SIDE, top: OWN_CURVE.top, right: MARGIN.right };
    const side = Math.max(0, Math.min(height, box - half - margin.left - margin.right));
    return {
      layout: "split",
      box,
      curve: {
        width: Math.max(
          0,
          box - margin.left - side - margin.right - OWN_CURVE.left - OWN_CURVE.right,
        ),
        height: side,
        margin: OWN_CURVE,
        ownAxis: true,
      },
      micro: { side, margin },
    };
  }
  // Both as wide as the diagram's plot area, between its left and right margins.
  return {
    layout: "stacked",
    box,
    curve: {
      width,
      height,
      margin: { ...OWN_CURVE, right: MARGIN.right },
      ownAxis: true,
    },
    micro: {
      side: width,
      margin: { ...MICRO_SIDE, left: MARGIN.left, right: MARGIN.right },
    },
  };
}

/** The two panels, for a figure export. */
export interface CoolingPanels {
  curve: PanelHandle<CurveGeometry>;
  micro: PanelHandle<MicroGeometry>;
}

/** The slider row and the side column it moves to (coolingControls.ts). */
export interface CoolingSlider {
  row: HTMLElement;
  column: HTMLElement;
}

/**
 * Builds the panels' box in `plots`, after the slice panel, and keeps their layout in step with
 * `row` (the plots' and the column's row) while the cooling mode is on: `row` gets
 * `data-cooling`, which styles/layout.css lays out by. The slider row goes under the diagram in
 * the wide layout, whose column is below, and to the top of the column in the others, where the
 * other modes keep their cut input.
 */
export function createCoolingPanels(
  plots: HTMLElement,
  row: HTMLElement,
  store: Store,
  slider: CoolingSlider,
): CoolingPanels {
  const box = document.createElement("div");
  box.className = "cooling-panels";
  const curveBox = document.createElement("div");
  curveBox.className = "plot cooling-box";
  const microBox = document.createElement("div");
  microBox.className = "micro-box";
  box.append(curveBox, microBox);
  plots.append(box);
  const curve = createCoolingCurve(curveBox, store);
  const micro = createMicrostructure(microBox, store);
  attachModeLayout(row, store, "cool", {
    sizes: (room) =>
      coolingSizes(room.row, room.plots, Math.max(0, room.height - COOLING_ROW), room.max),
    apply: (sizes) => {
      row.dataset.cooling = sizes.layout;
      row.style.setProperty("--cool-plots-width", `${sizes.box}px`);
      if (sizes.layout === "wide") {
        if (slider.row.parentElement !== plots) plots.append(slider.row);
      } else if (slider.column.firstElementChild !== slider.row) {
        slider.column.prepend(slider.row);
      }
      return { curve: sizes.curve, micro: sizes.micro };
    },
    resize: (geometry) => {
      curve.resize(geometry.curve);
      micro.resize(geometry.micro);
    },
    clear: () => {
      delete row.dataset.cooling;
      row.style.removeProperty("--cool-plots-width");
    },
  });
  return { curve, micro };
}
