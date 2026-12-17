// Where the α mode's box sits (alphaPad.ts), as the cooling mode's panels do (coolingLayout.ts):
// - *wide*, where the row holds the box beside the diagram at the diagram's plot width: right of
//   the diagram and as tall as it, the slice panel gone and the side column below. The box's
//   empty column narrows first, the fields' units going, before the box moves under the diagram;
//   once they fit, the diagram grows, up to --plots-max, until the two fill the row or its plot
//   area the window's height;
// - *under*, otherwise: over the slice panel's box, under the diagram.

import {
  MARGIN,
  plotHeight,
  plotWidth,
  SLICE_MARGIN,
  WIDE_GAP,
  WIDE_MAX,
  widestBox,
  type PlotSize,
} from "./geometry";

/** The gap above the box's top row, under the diagram's X-axis label, CSS px. */
export const PAD_TOP = 8;
/**
 * The row above the pad for the lock, *Line Compound* and the warning: a touch target's height
 * (§4.2), CSS px.
 */
export const LOCK_ROW = 44;
/** The gap under the pad, for its −30 tick label, CSS px. */
export const PAD_BOTTOM = 8;
/** The T_m,B slider's column, its value above the input: as wide as T_m,A's note, CSS px. */
export const TMB_COLUMN = 75;
/** The gap between the box's columns, CSS px (styles/alpha.css `.alpha-box`). */
export const COLUMN_GAP = 12;
/**
 * The least widths of the empty column, CSS px, that hold the α and T_m,B fields without a
 * compound: with their units (a 7 rem name, a 5 rem field), a name each left of its field (a
 * 2.25 rem name, 6 px apart from a 3.25 rem field), and a name over each field; narrower, they
 * stay in the side column (styles/alpha-controls.css `.alpha-box-fields`).
 */
export const FIELDS_UNITS_MIN = 210;
export const FIELDS_MIN = 36 + 6 + 52;
export const FIELDS_STACKED_MIN = 56;
/**
 * The least width of the empty column, CSS px, that holds the compound's three sliders lying flat,
 * each with a label and a 100 px track (alphaPad.ts).
 */
export const FLAT_WIDTH_MIN = 140;
/**
 * The least width of the empty column beside the diagram, CSS px: the fields without their units
 * and the compound's sliders lying flat both fit.
 */
export const WIDE_FREE_MIN = Math.max(FIELDS_MIN, FLAT_WIDTH_MIN);

/**
 * The box's size beside a diagram whose plot area is `plotW` px wide, its empty column `free` px
 * wide, CSS px.
 */
export function wideBox(
  plotW: number,
  free: number,
): { width: number; height: number; side: number } {
  const height = MARGIN.top + plotHeight(plotW) + MARGIN.bottom;
  const side = height - PAD_TOP - LOCK_ROW - PAD_BOTTOM;
  return { width: side + TMB_COLUMN + 2 * COLUMN_GAP + free, height, side };
}

/** The row width the wide layout takes with the diagram `box` px wide, its column `free`. */
const wideWidth = (box: number, free: number) =>
  box + WIDE_GAP + wideBox(plotWidth(box), free).width;

/** Where the box sits, the diagram's width and the box's empty column's, CSS px. */
export interface AlphaSizes {
  wide: boolean;
  box: number;
  free: number;
}

/**
 * Where the box goes in a row `rowWidth` px wide whose plots would be `plotsWidth` px wide alone
 * (`--plots-width`). `heightRoom` is the tallest plot area that keeps the diagram in the window,
 * and `wideMax` the widest the diagram goes (`--plots-max`). Beside the diagram, a narrowing row
 * first narrows the box's empty column, from the fields with their units (FIELDS_UNITS_MIN) to
 * WIDE_FREE_MIN, the units gone; only then does the box move under the diagram. A widening row,
 * once the units fit, grows the diagram instead.
 */
export function alphaSizes(
  rowWidth: number,
  plotsWidth: number,
  heightRoom = Infinity,
  wideMax = WIDE_MAX,
): AlphaSizes {
  const box = Math.floor(Math.min(plotsWidth, rowWidth));
  if (rowWidth < wideWidth(box, WIDE_FREE_MIN)) return { wide: false, box, free: 0 };
  const free = FIELDS_UNITS_MIN;
  if (rowWidth < wideWidth(box, free)) {
    return { wide: true, box, free: Math.floor(rowWidth - wideWidth(box, 0)) };
  }
  // The widest diagram whose row fits and plot area is not taller than the room (or than at
  // `box`, if that is taller already).
  const tallest = Math.max(heightRoom, plotHeight(plotWidth(box)));
  const fits = (w: number) => wideWidth(w, free) <= rowWidth && plotHeight(plotWidth(w)) <= tallest;
  return { wide: true, box: widestBox(box, fits, wideMax), free };
}

/**
 * The least width of the box's empty column that holds the three compound sliders upright, each
 * 44 px with 2.25 rem for its value, 8 px apart, CSS px; narrower (a phone), they lie flat,
 * stacked.
 */
const UPRIGHT_MIN = 3 * (44 + 36) + 2 * 8;
/**
 * The least pad side, and the least width of the empty column (FLAT_WIDTH_MIN), that hold the
 * three flat sliders, 44 px high each, 4 px apart, with a label and a 100 px track, CSS px. Short
 * of either (a window under about 505 px, every phone: the column is 1–108 px wide from 320 to
 * 440 px), the sliders stand upright in the pad's place instead, and a switch in the empty column
 * shows the one or the other.
 */
const FLAT_MIN = 3 * 44 + 2 * 4;
/**
 * The least width of the empty column on a narrow box, CSS px: the switch's 48 px, and the stacked
 * fields' (`FIELDS_STACKED_MIN`), so that neither leaves the box at any width.
 */
const COLUMN_LEAST = Math.max(48, FIELDS_STACKED_MIN);
/**
 * On the narrowest box (`compound-tight`), the gap between its columns and the T_m,B column,
 * without T_m,A's note, and the least pad side, the three sliders' 44 px each, CSS px.
 */
const GAP_TIGHT = 6;
const TMB_TIGHT = 52;
const SWAP_LEAST = 3 * 44;
/**
 * The least width of the empty column, CSS px, that holds *Line Compound* (124 px with its box);
 * narrower (a phone), it starts right of the pad instead, over the T_m,B slider.
 */
const ROW_LABEL_MIN = 130;
/**
 * The least width of the empty column, CSS px, that holds the warning beside *Line Compound* on
 * two lines; narrower, the warning lies over the pad's foot instead.
 */
const ROW_WARNING_MIN = 290;

/** The box's geometry for one size of the plots (`alphaBoxGeometry`), CSS px. */
export interface AlphaBox {
  width: number;
  height: number;
  /** The pad's side. */
  side: number;
  /** How far the box reaches left under the diagram's T axis, past the margin; 0 beside it. */
  reach: number;
  /** The width of the box's empty column. */
  free: number;
  /** The compound's sliders: upright in the column, flat there, or upright in the pad's place. */
  sliders: "upright" | "flat" | "swap";
  /** On the narrowest box, narrower gaps and T_m,B column, without T_m,A's note. */
  tight: boolean;
  /** *Line Compound* starts over the T_m,B slider, and the warning lies over the pad's foot. */
  rowFromTmb: boolean;
  narrowRow: boolean;
  /** The α and T_m,B fields fit in the column, with their units, or only stacked. */
  fieldsFit: boolean;
  fieldsUnits: boolean;
  fieldsStacked: boolean;
}

/**
 * The box's geometry for plots whose plot area is `size`. Under the diagram (`wideFree` null),
 * the pad is as high as the lower plot's box, but for the gap and the lock's row above it and the
 * gap under it; beside it, as high as the diagram, but for the same, with an empty column
 * `wideFree` px wide. The compound's sliders stand upright where the empty column is wide enough;
 * else lie flat, where it and the pad hold three; else stand upright in the pad's place, behind
 * the switch (§9 phase 19).
 */
export function alphaBoxGeometry(size: PlotSize, wideFree: number | null): AlphaBox {
  const beside = wideFree !== null ? wideBox(size.width, wideFree) : null;
  const height = beside?.height ?? SLICE_MARGIN.top + size.height + SLICE_MARGIN.bottom;
  let side = height - PAD_TOP - LOCK_ROW - PAD_BOTTOM;
  let width = beside?.width ?? size.width + MARGIN.right;
  let free = width - side - TMB_COLUMN - 2 * COLUMN_GAP;
  const swap = free < UPRIGHT_MIN && (side < FLAT_MIN || free < FLAT_WIDTH_MIN);
  // Where that leaves the switch or the fields too little room (under about 400 px), the box
  // reaches left under the diagram's T axis, as far as its margin.
  const reach = swap ? Math.min(MARGIN.left, Math.max(0, COLUMN_LEAST - free)) : 0;
  width += reach;
  free += reach;
  // Still short (under about 330 px), the gaps and the T_m,B column narrow, T_m,A's note goes;
  // then the pad, down to the three sliders' width.
  const tight = swap && free < COLUMN_LEAST;
  if (tight) {
    free += TMB_COLUMN - TMB_TIGHT + 2 * (COLUMN_GAP - GAP_TIGHT);
    const shrink = Math.min(Math.max(0, COLUMN_LEAST - free), Math.max(0, side - SWAP_LEAST));
    side -= shrink;
    free += shrink;
  }
  return {
    width,
    height,
    side,
    reach,
    free,
    sliders: swap ? "swap" : free < UPRIGHT_MIN ? "flat" : "upright",
    tight,
    rowFromTmb: free < ROW_LABEL_MIN,
    narrowRow: free < ROW_WARNING_MIN,
    // The fields with their units where the column has room, else without, and on two lines
    // each (name over field) where it is narrower still.
    fieldsFit: free >= FIELDS_STACKED_MIN,
    fieldsUnits: free >= FIELDS_UNITS_MIN,
    fieldsStacked: free < FIELDS_MIN,
  };
}
