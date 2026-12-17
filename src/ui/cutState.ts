// Where the cut starts and what the store derives from it (plan §4 item 5), shared by the store
// and the mode transitions in ui/modes/.

import { fieldsAt } from "../physics/cut";
import type { Diagram } from "../physics/diagram";
import type { Params } from "../physics/gibbs";
import { metastableTiesAt } from "../physics/metastable";
import type { PlotWindow } from "../physics/plotWindow";

/** What the store derives from the system and the cut. */
export function alongCut(params: Params, diagram: Diagram, cut: number) {
  return {
    atCut: fieldsAt(params, cut, diagram.scan.events),
    metastableAtCut: metastableTiesAt(params, diagram.metastable, cut),
  };
}

/** Where the cut starts, on first load and after a preset: the middle of the window (§4 item 5). */
export function defaultCut(window: PlotWindow): number {
  return 0.5 * (window.Tmin + window.Tmax);
}

export function clampCut(T: number, window: PlotWindow): number {
  return Math.min(window.Tmax, Math.max(window.Tmin, T));
}
