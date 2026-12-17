// Where the α mode's box sits (alphaPad.ts), as the cooling mode's panels do (coolingLayout.ts):
// - *wide*, where the row holds the box beside the diagram at the diagram's plot width: right of
//   the diagram and as tall as it, the slice panel gone and the side column below. The box's
//   empty column narrows first, the fields' units going, before the box moves under the diagram;
//   once they fit, the diagram grows, up to WIDE_MAX, until the two fill the row or its plot area
//   the window's height;
// - *under*, otherwise: over the slice panel's box, under the diagram.

import { MARGIN, plotHeight, plotWidth, WIDE_MAX } from "./geometry";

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
/** The gap between the box's columns, CSS px (styles/plots.css `.alpha-box`). */
export const COLUMN_GAP = 12;
/**
 * The least widths of the empty column, CSS px, that hold the α and T_m,B fields without a
 * compound: with their units (a 7 rem name, a 5 rem field), a name each left of its field (a
 * 2.25 rem name, 6 px apart from a 3.25 rem field), and a name over each field; narrower, they
 * stay in the side column (styles/plots.css `.alpha-box-fields`).
 */
export const FIELDS_UNITS_MIN = 210;
export const FIELDS_MIN = 36 + 6 + 52;
export const FIELDS_STACKED_MIN = 56;
/** The gap between the diagram's SVG and the box beside it, CSS px (styles/layout.css). */
const WIDE_GAP = 8;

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
 * (`--plots-width`). `heightRoom` is the tallest plot area that keeps the diagram in the window.
 * Beside the diagram, a narrowing row first narrows the box's empty column, from the fields with
 * their units (FIELDS_UNITS_MIN) to WIDE_FREE_MIN, the units gone; only then does the box move
 * under the diagram. A widening row, once the units fit, grows the diagram instead.
 */
export function alphaSizes(
  rowWidth: number,
  plotsWidth: number,
  heightRoom = Infinity,
): AlphaSizes {
  const box = Math.floor(Math.min(plotsWidth, rowWidth));
  if (rowWidth < wideWidth(box, WIDE_FREE_MIN)) return { wide: false, box, free: 0 };
  const free = FIELDS_UNITS_MIN;
  if (rowWidth < wideWidth(box, free)) {
    return { wide: true, box, free: Math.floor(rowWidth - wideWidth(box, 0)) };
  }
  // The widest diagram, never narrower than `box`, whose row fits and plot area is not taller
  // than the room (or than at `box`, if that is taller already).
  const tallest = Math.max(heightRoom, plotHeight(plotWidth(box)));
  const fits = (w: number) => wideWidth(w, free) <= rowWidth && plotHeight(plotWidth(w)) <= tallest;
  let lo = box;
  let hi = Math.max(box, WIDE_MAX);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  return { wide: true, box: lo, free };
}
