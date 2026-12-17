// The α mode's transitions (plan §9 phases 16, 17 and 19): pure functions of the state, which
// `Store` calls. Entering keeps the state left behind, to come back to.

import { computeDiagram, DEFAULT_COMPONENTS, isPreview } from "../../physics/diagram";
import { sameParams, type Params } from "../../physics/gibbs";
import { PRESETS } from "../../physics/presets";
import { alphaName, alphaPointOf, alphaSystem } from "../alphaPoint";
import { alongCut, defaultCut } from "../cutState";
import type { State } from "../state";
import { coolingStart, withCooling } from "./cool";

/** While the α mode is on: the state it was entered from, and the parameters it started at. */
export interface AlphaKept {
  state: State;
  entry: Params;
}

/**
 * Entering the α mode from `state`: its α_s, α_l, T_m,B and line compound (`alphaPointOf`; a
 * compound with a range is dropped), with the fixed components, the α mode's window, the cut in
 * its middle, no lever rule and *Stay on the axes* unticked. `kept` is what `leaveAlpha` needs.
 */
export function enterAlpha(state: State): { state: State; kept: AlphaKept } {
  const { params, window } = alphaSystem(alphaPointOf(state.params));
  const diagram = computeDiagram(params, window);
  const cut = defaultCut(window);
  return {
    kept: { state, entry: params },
    state: {
      ...state,
      mode: "alpha",
      name: alphaName(params),
      params,
      window,
      components: DEFAULT_COMPONENTS,
      auto: false,
      diagram,
      cut,
      ...alongCut(params, diagram, cut),
      showLever: false,
      alpha: { lock: false, moving: false },
      cool: { time: null, path: null, x0Moving: false },
    },
  };
}

/**
 * Leaving the α mode for `mode`, the Δg^M or the cooling mode: the state it was entered from
 * (`kept`), in `mode`, if its system is still the one it started at; otherwise that system (a
 * preset, with its name and window, where it has a preset's parameters; else named from its
 * values, in the α mode's window), with *auto* unticked and the cut in the window's middle, or in
 * the cooling mode at its top, keeping X₀ and the lever rule. The Metastable toggle and the Labels
 * button carry over either way. Without `kept`, only the mode changes.
 */
export function leaveAlpha(state: State, kept: AlphaKept | null, mode: "dg" | "cool"): State {
  if (!kept) return withCooling({ ...state, mode, cool: { ...state.cool, time: null } });
  const {
    params,
    window,
    diagram: shown,
    showMetastable,
    showFieldLabels,
    showPointLabels,
  } = state;
  if (sameParams(params, kept.entry)) {
    return withCooling({
      ...kept.state,
      mode,
      cool: { ...kept.state.cool, time: null },
      showMetastable,
      showFieldLabels,
      showPointLabels,
    });
  }
  // At a preset's parameters the Δg^M mode takes the preset, in its own window.
  const match = PRESETS.find((p) => sameParams(params, p.params));
  const target = match ? match.window : window;
  // A drag can leave a preview on screen; the Δg^M mode draws the full diagram.
  const diagram = match || isPreview(shown) ? computeDiagram(params, target) : shown;
  const cut = mode === "cool" ? coolingStart(target) : defaultCut(target);
  return withCooling({
    ...state,
    mode,
    name: match ? match.label : alphaName(params),
    window: target,
    auto: false,
    diagram,
    cut,
    ...alongCut(params, diagram, cut),
    showLever: kept.state.showLever,
    X0: kept.state.X0,
    alpha: { ...state.alpha, moving: false },
    cool: { ...state.cool, time: null, x0Moving: false },
  });
}
