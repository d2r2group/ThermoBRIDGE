// The SVG patterns the plots fill with (plan §4 items 2 and 3, §9 phase 21): the two-phase
// fields' checkerboards, which the slice panel's shading and the figure export's field paths
// share, and the hatches under an invariant's tangent.

import type { Selection } from "d3";
import { INVARIANT_FAMILIES } from "./diagram/eventMarkers";
import { CHECKER_CELL, DIAMOND_KINDS, KIND_COLOURS, TWO_PHASE_KINDS } from "./regions";

/**
 * Appends to `defs` one checkerboard pattern per two-phase kind, ids `${prefix}-${kind}`, matching
 * the diagram's bitmap (regions.ts `paintRegions`, `checkerColour`): cells of CHECKER_CELL px in
 * the kind's two colours from the plot area's origin, turned 45° for a diamond kind. The colours
 * are opaque here; the shade carries the region opacity. The figure export's field paths use them
 * too (plan §9 phase 21).
 */
export function appendCheckerPatterns(
  defs: Selection<SVGDefsElement, unknown, null, undefined>,
  prefix: string,
): void {
  const tile = 2 * CHECKER_CELL; // one whole repeat of the cells
  // The second colour's cells: those whose column and row indices differ in parity.
  const cells =
    `M${CHECKER_CELL},0h${CHECKER_CELL}v${CHECKER_CELL}h${-CHECKER_CELL}Z` +
    `M0,${CHECKER_CELL}h${CHECKER_CELL}v${CHECKER_CELL}h${-CHECKER_CELL}Z`;
  for (const kind of TWO_PHASE_KINDS) {
    const [a, b] = KIND_COLOURS[kind];
    const pattern = defs
      .append("pattern")
      .attr("id", `${prefix}-${kind}`)
      .attr("class", "checker")
      .attr("data-kind", kind)
      .attr("patternUnits", "userSpaceOnUse")
      .attr("patternTransform", DIAMOND_KINDS.includes(kind) ? "rotate(45)" : null)
      .attr("width", tile)
      .attr("height", tile);
    pattern.append("rect").attr("width", tile).attr("height", tile).style("fill", `var(${a})`);
    pattern.append("path").attr("d", cells).style("fill", `var(${b})`);
  }
}

/** The hatch's period and its stripes' width, CSS px. */
const HATCH = { period: 8, stripe: 3 } as const;

/**
 * Appends to `defs` one hatch per invariant prefix, ids `${prefix}-${family}`: stripes at 45° in
 * the family's marker colour on the background, the fill under a tangent that touches three
 * phases (no other field is striped).
 */
export function appendHatchPatterns(
  defs: Selection<SVGDefsElement, unknown, null, undefined>,
  prefix: string,
): void {
  for (const family of INVARIANT_FAMILIES) {
    const pattern = defs
      .append("pattern")
      .attr("id", `${prefix}-${family}`)
      .attr("class", "hatch")
      .attr("data-family", family)
      .attr("patternUnits", "userSpaceOnUse")
      .attr("patternTransform", "rotate(45)")
      .attr("width", HATCH.period)
      .attr("height", HATCH.period);
    pattern
      .append("rect")
      .attr("width", HATCH.period)
      .attr("height", HATCH.period)
      .style("fill", "var(--bg)");
    pattern
      .append("rect")
      .attr("width", HATCH.stripe)
      .attr("height", HATCH.period)
      .style("fill", `var(--invariant-${family})`);
  }
}
