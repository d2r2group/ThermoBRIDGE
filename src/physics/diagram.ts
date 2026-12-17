// The diagram pipeline (plan §2.2, §9 phases 15 and 22): from a system's parameters and window
// to what the plots draw, and the cooling path of one composition through it. Moved out of
// ui/state.ts in CR6 (plan §13.2), so that the α mode's worker imports physics only.

import { boundaries, type Boundary } from "./boundaries";
import { ledger, type Ledger } from "./constituents";
import { coolingCurve, type CoolingCurve } from "./enthalpy";
import { scan, scanIsFor, STEP, type Scan } from "./events";
import { fields, type Naming } from "./fields";
import type { Params } from "./gibbs";
import { metastable, type MetastableTie } from "./metastable";
import { coolingPath, type CoolingPath } from "./path";
import type { PlotWindow } from "./plotWindow";
import { spinodal, type SpinodalRun } from "./spinodal";

/** The names of the two components, under the ends of the X axis ("A" and "B" by default). */
export interface Components {
  A: string;
  B: string;
}

export const DEFAULT_COMPONENTS: Components = { A: "A", B: "B" };

/**
 * What the plots draw of one system: the scan of its window, its boundaries, its names, the
 * metastable extensions of its tie lines with liquid at one end and the visible runs of its
 * spinodals.
 */
export interface Diagram {
  scan: Scan;
  boundaries: Boundary[];
  naming: Naming;
  metastable: MetastableTie[];
  spinodals: SpinodalRun[];
}

/**
 * The cooling mode's path of X₀ through the diagram (plan §9 phases 22–23), with its ledger of
 * constituents and its cooling curve, derived once per change of system or X₀.
 */
export interface Cooling {
  /** What it was derived from, so that the store knows when it is stale. */
  diagram: Diagram;
  X0: number;
  path: CoolingPath;
  ledger: Ledger;
  curve: CoolingCurve;
}

/**
 * The diagram of a system; throws for a system that does not pass `validate` (plan §2.2). The
 * scan `given` (from `checkSystem`) is used when it is this system's, so that Apply scans once.
 * The component names name a line compound. A `step` coarser than STEP gives the α mode's
 * preview (plan §9 phase 15).
 */
export function computeDiagram(
  params: Params,
  window: PlotWindow,
  given?: Scan,
  components: Components = DEFAULT_COMPONENTS,
  step = STEP,
): Diagram {
  const scanned =
    given && scanIsFor(given, params, window, step) ? given : scan(params, window, step);
  return {
    scan: scanned,
    boundaries: boundaries(scanned),
    naming: fields(scanned, components),
    metastable: metastable(scanned),
    spinodals: spinodal(scanned),
  };
}

/** Whether `diagram` is a preview, scanned coarser than STEP (plan §9 phase 15). */
export const isPreview = (diagram: Diagram) => diagram.scan.step !== STEP;

/**
 * The cooling path of X₀ in `diagram`, with its ledger and curve, or null where it could not be
 * computed (a bug in the path, which the page survives: the mode then shows no curve).
 */
export function computeCooling(params: Params, diagram: Diagram, X0: number): Cooling | null {
  try {
    const path = coolingPath(params, diagram, X0);
    return { diagram, X0, path, ledger: ledger(path), curve: coolingCurve(params, path) };
  } catch (err) {
    console.warn("ThermoBRIDGE: no cooling path", err);
    return null;
  }
}
