// The cooling mode's transitions and derived state (plan §9 phases 22–23): pure functions of the
// state, which `Store` calls.

import { computeCooling, type Cooling } from "../../physics/diagram";
import type { PlotWindow } from "../../physics/plotWindow";
import type { State } from "../state";

/** Where the cooling mode puts the cooling point for a new system (plan §9 phase 23): the top. */
export const coolingStart = (window: PlotWindow) => window.Tmax;

/**
 * The path event that the logo moves the cooling point to (plan §9 phase 23): the highest one
 * below T, the cooling direction; null below the last, where the logo goes back to the top.
 */
export function nextPathEvent(cooling: Cooling | null, T: number) {
  return cooling?.path.events.find((e) => e.T < T - 1e-9) ?? null;
}

/**
 * `state` with its cooling path for its system and X₀ in the cooling mode, computed only when
 * either has changed, and with none in the other modes.
 */
export function withCooling(state: State): State {
  const { mode, cool, diagram, X0, params } = state;
  if (mode !== "cool") {
    return cool.path === null ? state : { ...state, cool: { ...cool, path: null } };
  }
  if (cool.path && cool.path.diagram === diagram && cool.path.X0 === X0) return state;
  return { ...state, cool: { ...cool, path: computeCooling(params, diagram, X0) } };
}

/** `state` in `mode` with only the mode changed and the time on the curve cleared. */
const switched = (state: State, mode: "dg" | "cool"): State =>
  withCooling({ ...state, mode, cool: { ...state.cool, time: null } });

/**
 * Entering the cooling mode from the Δg^M mode: the cut becomes the cooling point's T and X₀ is
 * kept, so only the mode changes, and the path is derived.
 */
export const enterCool = (state: State): State => switched(state, "cool");

/** Leaving the cooling mode for the Δg^M mode: the cut and X₀ are kept, the path dropped. */
export const leaveCool = (state: State): State => switched(state, "dg");
