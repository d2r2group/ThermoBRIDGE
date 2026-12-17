// App state (plan §1, §9 phases 3–9, 16–18 and 23): the mode, the system (its name, parameters,
// window, component names and whether its window was fitted automatically), the cut temperature T*
// (the cooling point's T in the cooling mode), whether the metastable lines are shown, whether the
// lever rule is shown with its X₀ (the cooling point's X₀), and the α mode's *Stay on the axes*
// box, with the diagram that the physics core computes from the system once per change, the fields
// and metastable tie lines along the cut, and in the cooling mode the cooling path of X₀ with its
// ledger and cooling curve. Adapted from pTerrain's ui/state.ts.

import type { Mode } from "./modes";
import { boundaries, type Boundary } from "../physics/boundaries";
import { ledger, type Ledger } from "../physics/constituents";
import { fieldsAt } from "../physics/cut";
import { coolingCurve, temperatureAt, type CoolingCurve } from "../physics/enthalpy";
import {
  invariantsOf,
  scan,
  scanIsFor,
  STEP,
  type DiagramEvent,
  type Scan,
} from "../physics/events";
import { fields, type Naming } from "../physics/fields";
import { sameParams, type Params } from "../physics/gibbs";
import type { PlotWindow } from "../physics/plotWindow";
import {
  metastable,
  metastableTiesAt,
  type MetastableAtCut,
  type MetastableTie,
} from "../physics/metastable";
import type { Field } from "../physics/hull";
import { coolingPath, type CoolingPath } from "../physics/path";
import { preset, PRESETS, type PresetId, type System } from "../physics/presets";
import { spinodal, type SpinodalRun } from "../physics/spinodal";
import { alphaName, alphaPointOf, alphaSystem } from "./alphaPoint";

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
 * The page's three modes (plan §9 phases 16 and 23): the Δg^M mode moves a cut through one system,
 * the α mode moves through the systems on an α_s–α_l pad, and the cooling mode follows one
 * composition X₀ down in T.
 */
export type { Mode };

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

export interface State {
  mode: Mode;
  /**
   * The system's name (plan §8 row 17): the preset's label after a menu choice, otherwise what was
   * last applied (*Custom* by default). It changes nothing in the physics.
   */
  name: string;
  params: Params;
  window: PlotWindow;
  components: Components;
  /** Whether `window` came from `autoWindow` (the Parameters panel's *auto* box) when applied. */
  auto: boolean;
  /** Derived from `params` and `window`. */
  diagram: Diagram;
  /** The cut temperature T*, K, inside the window; in the cooling mode the cooling point's T. */
  cut: number;
  /**
   * The fields along the cut, from the hull at T* (`fieldsAt`): what the slice panel, the guide
   * lines and the bold values draw. Derived from the system and `cut`.
   */
  atCut: Field[];
  /** The metastable extensions that reach the cut, each with its tie line there. */
  metastableAtCut: MetastableAtCut[];
  /** Whether the metastable lines are drawn (plan §1), set by the Metastable toggle. */
  showMetastable: boolean;
  /** Whether the diagram names its fields (and a line compound), set by the Labels button. */
  showFieldLabels: boolean;
  /** Whether the diagram names each marked point ("Eutectic, 634 K"), set by the Labels button. */
  showPointLabels: boolean;
  /** Whether the lever rule is shown (plan §4 item 7), set by the Lever toggle. */
  showLever: boolean;
  /**
   * The lever rule's overall composition X₀ in [0, 1], and the cooling mode's; kept when the cut,
   * the system or the mode changes.
   */
  X0: number;
  /**
   * In the cooling mode, the path of X₀ (`Cooling`), or null where it could not be computed;
   * null in the other modes, which do not derive it.
   */
  cooling: Cooling | null;
  /**
   * The time on the cooling curve while Play has put the cooling point there (plan §9 phase 23),
   * so that the point moves along an arrest, where T stands still; null otherwise, the point
   * then at the time the curve reaches `cut` (`timeAt`). Any other move of the cut clears it.
   */
  coolTime: number | null;
  /** The α mode's *Stay on the axes* box (plan §9 phase 17), unticked each time the mode opens. */
  alphaLock: boolean;
  /**
   * Whether the α mode's knob or slider is moving (plan §9 phase 15): set by each move and cleared
   * once it rests or is released, so that a full diagram from the cache drawn mid-drag hides its
   * field labels and points' names as a preview does, rather than flash them.
   */
  alphaMoving: boolean;
  /**
   * Whether X₀ is being dragged, by its triangle under the diagram or the cooling mode's slider:
   * the microstructure, whose grains are seeded by X₀, then waits for the release.
   */
  x0Moving: boolean;
}

export type Listener = (state: Readonly<State>, prev: Readonly<State>) => void;

/** Whether any of `keys` changed by reference from `prev` to `state`. */
export const changed = (
  state: Readonly<State>,
  prev: Readonly<State>,
  keys: readonly (keyof State)[],
) => keys.some((k) => state[k] !== prev[k]);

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
    boundaries: boundaries(params, window, scanned),
    naming: fields(params, window, scanned, components),
    metastable: metastable(params, window, scanned),
    spinodals: spinodal(params, window, scanned),
  };
}

/** Whether `diagram` is a preview, scanned coarser than STEP (plan §9 phase 15). */
export const isPreview = (diagram: Diagram) => diagram.scan.step !== STEP;

/**
 * Whether the field labels and points' names wait: for a preview, and for any diagram
 * while the α mode's knob is moving, so that they do not flash on cached full diagrams.
 */
export const labelsWait = (state: Readonly<State>) => isPreview(state.diagram) || state.alphaMoving;

/** What the store derives from the system and the cut. */
function alongCut(params: Params, diagram: Diagram, cut: number) {
  return {
    atCut: fieldsAt(params, cut, diagram.scan.events),
    metastableAtCut: metastableTiesAt(params, diagram.metastable, cut),
  };
}

/**
 * `state` with the cut at T, clamped into the window, and what the cut derives; for a figure
 * series (plan §9 phase 20), which draws the plots at cuts the store never takes.
 */
export function stateAtCut(state: Readonly<State>, T: number): Readonly<State> {
  const cut = clampCut(T, state.window);
  return { ...state, cut, ...alongCut(state.params, state.diagram, cut) };
}

/** Where the lever rule's X₀ starts (plan §4 item 7). */
export const DEFAULT_X0 = 0.5;

/** Where the cut starts, on first load and after a preset: the middle of the window (§4 item 5). */
export function defaultCut(window: PlotWindow): number {
  return 0.5 * (window.Tmin + window.Tmax);
}

/** Where the cooling mode puts the cooling point for a new system (plan §9 phase 23): the top. */
export const coolingStart = (window: PlotWindow) => window.Tmax;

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

/**
 * The path event that the logo moves the cooling point to (plan §9 phase 23): the highest one
 * below T, the cooling direction; null below the last, where the logo goes back to the top.
 */
export function nextPathEvent(cooling: Cooling | null, T: number) {
  return cooling?.path.events.find((e) => e.T < T - 1e-9) ?? null;
}

/**
 * The invariant that the logo moves the cut to (plan §4.3): the lowest one above
 * `cut`, or past the highest the lowest of all; null for a system without one.
 */
export function nextInvariant(events: readonly DiagramEvent[], cut: number): DiagramEvent | null {
  const invariants = invariantsOf(events);
  return invariants.find((e) => e.T > cut) ?? invariants[0] ?? null;
}

export function clampCut(T: number, window: PlotWindow): number {
  return Math.min(window.Tmax, Math.max(window.Tmin, T));
}

/** The label of the preset that `system` is (the same objects), else *Custom*. */
function labelOf(system: System): string {
  return (
    PRESETS.find((p) => p.params === system.params && p.window === system.window)?.label ?? "Custom"
  );
}

/**
 * A minimal observable store. Every change replaces the state object, so listeners can diff. In
 * the α mode it keeps the Δg^M mode's state, to come back to.
 */
export class Store {
  #state: State;
  #listeners = new Set<Listener>();
  /** While the α mode is on: the Δg^M mode's state, and the parameters the α mode started at. */
  #kept: { state: State; entry: Params } | null = null;

  constructor(system: System, components: Components = DEFAULT_COMPONENTS, name = labelOf(system)) {
    const diagram = computeDiagram(system.params, system.window, undefined, components);
    const cut = defaultCut(system.window);
    this.#state = {
      mode: "dg",
      name,
      params: system.params,
      window: system.window,
      components,
      auto: false,
      diagram,
      cut,
      ...alongCut(system.params, diagram, cut),
      showMetastable: true,
      showFieldLabels: true,
      showPointLabels: false,
      showLever: false,
      X0: DEFAULT_X0,
      cooling: null,
      coolTime: null,
      alphaLock: false,
      alphaMoving: false,
      x0Moving: false,
    };
  }

  get state(): Readonly<State> {
    return this.#state;
  }

  /** Calls `listener` after every change; returns a function that unsubscribes it. */
  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /**
   * Calls `fn` after a change in which one of `keys` changed by reference (R1, plan §13.1);
   * returns a function that unsubscribes it.
   */
  watch(keys: readonly (keyof State)[], fn: Listener): () => void {
    return this.subscribe((state, prev) => {
      if (changed(state, prev, keys)) fn(state, prev);
    });
  }

  /**
   * Calls `fn(value, prev)` after a change in which `selector`'s value changed by `eq`; returns a
   * function that unsubscribes it.
   */
  select<T>(
    selector: (state: Readonly<State>) => T,
    fn: (value: T, prev: T, state: Readonly<State>) => void,
    eq: (a: T, b: T) => boolean = Object.is,
  ): () => void {
    return this.subscribe((state, prev) => {
      const [value, before] = [selector(state), selector(prev)];
      if (!eq(value, before)) fn(value, before, state);
    });
  }

  /**
   * Moves the cut to T, clamped into the window, and clears `coolTime`; a value that is not a
   * number is ignored.
   */
  setCut(T: number): void {
    if (!Number.isFinite(T)) return;
    const next = clampCut(T, this.#state.window);
    if (next === this.#state.cut) {
      if (this.#state.coolTime !== null) this.#update({ coolTime: null });
      return;
    }
    const { params, diagram } = this.#state;
    this.#update({ cut: next, ...alongCut(params, diagram, next), coolTime: null });
  }

  /**
   * Puts the cooling point at time t on the cooling curve (Play, plan §9 phase 23): T from the
   * curve (`temperatureAt`), held at an arrest's T while it lasts. Only in the cooling mode.
   */
  setCoolTime(t: number): void {
    const { mode, cooling, params, diagram } = this.#state;
    if (mode !== "cool" || !cooling || !Number.isFinite(t)) return;
    const time = Math.min(cooling.curve.duration, Math.max(0, t));
    const cut = clampCut(temperatureAt(cooling.curve, time), this.#state.window);
    const along = cut === this.#state.cut ? {} : { cut, ...alongCut(params, diagram, cut) };
    this.#update({ ...along, coolTime: time });
  }

  /**
   * Replaces the system, which must pass `validate`, and recomputes its diagram, even when it is
   * the same system, so that listeners can tell an applied system from other changes. With
   * `resetCut` the cut goes to the middle of the new window (a preset); otherwise it keeps its
   * value, clamped into the window. In the cooling mode the cut goes to the window's top
   * (`coolingStart`), where the cooling curve starts, either way. `scan`, the system's scan from `checkSystem`, saves scanning
   * it again; `diagram`, the system's diagram from the α mode's cache, saves computing it. In the
   * α mode the name follows the system's values (`alphaName`) unless one is given; `alphaMoving`
   * sets the flag of that name, which is otherwise kept.
   */
  setSystem(
    system: System,
    {
      name = this.#state.mode === "alpha" ? alphaName(system.params) : this.#state.name,
      components = this.#state.components,
      auto = this.#state.auto,
      resetCut = false,
      scan,
      diagram: given,
      alphaMoving = this.#state.alphaMoving,
    }: {
      name?: string;
      components?: Components;
      auto?: boolean;
      resetCut?: boolean;
      scan?: Scan;
      diagram?: Diagram;
      alphaMoving?: boolean;
    } = {},
  ): void {
    const { params, window } = system;
    const diagram = given ?? computeDiagram(params, window, scan, components);
    const cut =
      this.#state.mode === "cool"
        ? coolingStart(window)
        : resetCut
          ? defaultCut(window)
          : clampCut(this.#state.cut, window);
    this.#update({
      name,
      params,
      window,
      components,
      auto,
      diagram,
      cut,
      ...alongCut(params, diagram, cut),
      coolTime: null,
      alphaMoving,
    });
  }

  /**
   * Applies a preset (plan §4 item 5): its label as the name, its parameters and window, the
   * default component names, the *auto* box unticked, and the cut in the middle of its window.
   */
  applyPreset(id: PresetId): void {
    const p = preset(id);
    this.setSystem(p, {
      name: p.label,
      components: DEFAULT_COMPONENTS,
      auto: false,
      resetCut: true,
    });
  }

  /**
   * The logo's click (plan §4.3): moves the cut to `nextInvariant`, which does nothing in a system
   * without an invariant; in the cooling mode, the cooling point to `nextPathEvent`, or below the
   * last one back to the window's top; in the α mode, which has no cut, nothing.
   */
  snapToInvariant(): void {
    const { diagram, cut, mode, cooling, window } = this.#state;
    if (mode === "cool") {
      this.setCut(nextPathEvent(cooling, cut)?.T ?? coolingStart(window));
      return;
    }
    const target = nextInvariant(diagram.scan.events, cut);
    if (target && mode === "dg") this.setCut(target.T);
  }

  setShowMetastable(show: boolean): void {
    if (show !== this.#state.showMetastable) this.#update({ showMetastable: show });
  }

  /**
   * Steps the Labels button on, one half at a time: field names alone, then with the marked
   * points' names, then the points' names alone, then neither, then field names alone again.
   */
  cycleLabels(): void {
    const { showFieldLabels: fields, showPointLabels: points } = this.#state;
    if (fields && !points) this.#update({ showPointLabels: true });
    else if (fields) this.#update({ showFieldLabels: false });
    else if (points) this.#update({ showPointLabels: false });
    else this.#update({ showFieldLabels: true });
  }

  /**
   * Shows or hides the lever rule; the α mode has none, and the cooling mode always shows its tie
   * line, so the toggle waits for the Δg^M mode.
   */
  setShowLever(show: boolean): void {
    if (show !== this.#state.showLever && this.#state.mode === "dg") {
      this.#update({ showLever: show });
    }
  }

  /**
   * Switches the mode (plan §9 phases 16, 19 and 23). Between the Δg^M and the cooling mode only
   * the mode changes, so the cut (the cooling point's T) and X₀ are kept. Entering the α mode
   * keeps the state of the mode it leaves and starts from its α_s, α_l, T_m,B and line compound
   * (`alphaPointOf`; a compound with a range is dropped), with the fixed components, the α mode's
   * window, no lever rule and *Stay on the axes* unticked. Leaving it gives `viewState`. The
   * Metastable toggle and the Labels button are the same in every mode.
   */
  setMode(mode: Mode): void {
    const from = this.#state.mode;
    if (mode === from) return;
    if (mode === "alpha") this.#enterAlpha();
    else if (from === "alpha") this.#leaveAlpha(mode);
    else this.#update({ mode, coolTime: null });
  }

  #enterAlpha(): void {
    const { params, window } = alphaSystem(alphaPointOf(this.#state.params));
    this.#kept = { state: this.#state, entry: params };
    const diagram = computeDiagram(params, window);
    const cut = defaultCut(window);
    this.#update({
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
      coolTime: null,
      alphaLock: false,
      alphaMoving: false,
      x0Moving: false,
    });
  }

  /**
   * The state that switching to `mode`, the Δg^M or the cooling mode, would give, without
   * switching; a TDB or figure export (plan §9 phase 20) writes `viewState("dg")`. From the other
   * of the two, the state with only its mode changed. From the α mode, the state it was entered
   * from (`#kept`), in `mode`, if its system is still the one it started at; otherwise that system
   * (a preset, with its name and window, where it has a preset's parameters; else named from its
   * values, in the α mode's window), with *auto* unticked and the cut in the window's middle, or
   * in the cooling mode at its top, keeping X₀ and the lever rule.
   */
  viewState(mode: "dg" | "cool"): Readonly<State> {
    const kept = this.#kept;
    if (this.#state.mode === mode) return this.#state;
    if (this.#state.mode !== "alpha" || !kept) {
      return withCooling({ ...this.#state, mode, coolTime: null });
    }
    const {
      params,
      window,
      diagram: shown,
      showMetastable,
      showFieldLabels,
      showPointLabels,
    } = this.#state;
    if (sameParams(params, kept.entry)) {
      return withCooling({
        ...kept.state,
        mode,
        coolTime: null,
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
      ...this.#state,
      mode,
      name: match ? match.label : alphaName(params),
      window: target,
      auto: false,
      diagram,
      cut,
      ...alongCut(params, diagram, cut),
      showLever: kept.state.showLever,
      X0: kept.state.X0,
      coolTime: null,
      alphaMoving: false,
      x0Moving: false,
    });
  }

  #leaveAlpha(mode: "dg" | "cool"): void {
    const next = this.viewState(mode);
    this.#kept = null;
    this.#update(next);
  }

  /** Ticks or unticks the α mode's *Stay on the axes* box. */
  setAlphaLock(locked: boolean): void {
    if (locked !== this.#state.alphaLock) this.#update({ alphaLock: locked });
  }

  /** Sets whether the α mode's knob or slider is moving (`State.alphaMoving`). */
  setAlphaMoving(moving: boolean): void {
    if (moving !== this.#state.alphaMoving) this.#update({ alphaMoving: moving });
  }

  /** Sets whether X₀ is being dragged (`State.x0Moving`). */
  setX0Moving(moving: boolean): void {
    if (moving !== this.#state.x0Moving) this.#update({ x0Moving: moving });
  }

  /** Moves the lever rule's X₀ to X, clamped into [0, 1]; a value that is not a number is ignored. */
  setX0(X: number): void {
    if (!Number.isFinite(X)) return;
    const next = Math.min(1, Math.max(0, X));
    if (next !== this.#state.X0) this.#update({ X0: next });
  }

  /** Replaces the state with `patch` applied, its cooling path brought up to date (`withCooling`). */
  #update(patch: Partial<State>): void {
    const prev = this.#state;
    this.#state = withCooling({ ...prev, ...patch });
    for (const listener of this.#listeners) listener(this.#state, prev);
  }
}

/**
 * `state` with its cooling path for its system and X₀ in the cooling mode, computed only when
 * either has changed, and with none in the other modes.
 */
function withCooling(state: State): State {
  const { mode, cooling, diagram, X0, params } = state;
  if (mode !== "cool") return cooling === null ? state : { ...state, cooling: null };
  if (cooling && cooling.diagram === diagram && cooling.X0 === X0) return state;
  return { ...state, cooling: computeCooling(params, diagram, X0) };
}
