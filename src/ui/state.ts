// App state (plan §1, §9 phases 3–9, 16–18 and 23): the mode, the system (its name, parameters,
// window, component names and whether its window was fitted automatically), the cut temperature T*
// (the cooling point's T in the cooling mode), whether the metastable lines are shown, whether the
// lever rule is shown with its X₀ (the cooling point's X₀), and the α mode's *Stay on the axes*
// box, with the diagram that the physics core computes from the system once per change, the fields
// and metastable tie lines along the cut, and in the cooling mode the cooling path of X₀ with its
// ledger and cooling curve. The pipeline is in physics/diagram.ts and the mode transitions in
// ui/modes/ (plan §13.2 CR6). Adapted from pTerrain's ui/state.ts.

import type { Mode } from "./modes";
import {
  computeDiagram,
  DEFAULT_COMPONENTS,
  isPreview,
  type Components,
  type Cooling,
  type Diagram,
} from "../physics/diagram";
import { temperatureAt } from "../physics/enthalpy";
import { invariantsOf, type DiagramEvent, type Scan } from "../physics/events";
import type { Params } from "../physics/gibbs";
import type { PlotWindow } from "../physics/plotWindow";
import type { MetastableAtCut } from "../physics/metastable";
import type { Field } from "../physics/hull";
import { preset, PRESETS, type PresetId, type System } from "../physics/presets";
import { alphaName } from "./alphaPoint";
import { alongCut, clampCut, defaultCut } from "./cutState";
import { enterAlpha, leaveAlpha, type AlphaKept } from "./modes/alpha";
import { coolingStart, enterCool, leaveCool, nextPathEvent, withCooling } from "./modes/cool";

/**
 * The page's three modes (plan §9 phases 16 and 23): the Δg^M mode moves a cut through one system,
 * the α mode moves through the systems on an α_s–α_l pad, and the cooling mode follows one
 * composition X₀ down in T.
 */
export type { Mode };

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
  /** The α mode's own fields. */
  alpha: Readonly<AlphaState>;
  /** The cooling mode's own fields, and the drag of X₀. */
  cool: Readonly<CoolState>;
}

/** The α mode's fields of `State` (plan §9 phases 15 and 17). */
export interface AlphaState {
  /** The *Stay on the axes* box, unticked each time the mode opens. */
  lock: boolean;
  /**
   * Whether the knob or slider is moving: set by each move and cleared once it rests or is
   * released, so that a full diagram from the cache drawn mid-drag hides its field labels and
   * points' names as a preview does, rather than flash them.
   */
  moving: boolean;
}

/** The cooling mode's fields of `State` (plan §9 phases 22–23). */
export interface CoolState {
  /**
   * The time on the cooling curve while Play has put the cooling point there, so that the point
   * moves along an arrest, where T stands still; null otherwise, the point then at the time the
   * curve reaches `cut` (`timeAt`). Any other move of the cut clears it.
   */
  time: number | null;
  /**
   * In the cooling mode, the path of X₀ (`Cooling`), or null where it could not be computed;
   * null in the other modes, which do not derive it.
   */
  path: Cooling | null;
  /**
   * Whether X₀ is being dragged, by its triangle under the diagram or the cooling mode's slider:
   * the microstructure, whose grains are seeded by X₀, then waits for the release.
   */
  x0Moving: boolean;
}

export type Listener = (state: Readonly<State>, prev: Readonly<State>) => void;

/** A key of `State`, or of one of its mode groups as `"alpha.lock"` or `"cool.time"`. */
export type WatchKey = keyof State | `alpha.${keyof AlphaState}` | `cool.${keyof CoolState}`;

/** The value of `key` in `state`. */
function valueOf(state: Readonly<State>, key: WatchKey): unknown {
  const dot = key.indexOf(".");
  if (dot < 0) return state[key as keyof State];
  const group = state[key.slice(0, dot) as "alpha" | "cool"];
  return (group as unknown as Record<string, unknown>)[key.slice(dot + 1)];
}

/** Whether any of `keys` changed by reference from `prev` to `state`. */
export const changed = (state: Readonly<State>, prev: Readonly<State>, keys: readonly WatchKey[]) =>
  keys.some((k) => valueOf(state, k) !== valueOf(prev, k));

/**
 * Whether the field labels and points' names wait: for a preview, and for any diagram
 * while the α mode's knob is moving, so that they do not flash on cached full diagrams.
 */
export const labelsWait = (state: Readonly<State>) =>
  isPreview(state.diagram) || state.alpha.moving;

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

/**
 * The invariant that the logo moves the cut to (plan §4.3): the lowest one above
 * `cut`, or past the highest the lowest of all; null for a system without one.
 */
export function nextInvariant(events: readonly DiagramEvent[], cut: number): DiagramEvent | null {
  const invariants = invariantsOf(events);
  return invariants.find((e) => e.T > cut) ?? invariants[0] ?? null;
}

/** The label of the preset that `system` is (the same objects), else *Custom*. */
function labelOf(system: System): string {
  return (
    PRESETS.find((p) => p.params === system.params && p.window === system.window)?.label ?? "Custom"
  );
}

/**
 * A minimal observable store. Every change replaces the state object, so listeners can diff. In
 * the α mode it keeps the state of the mode it was entered from, to come back to.
 */
export class Store {
  #state: State;
  #listeners = new Set<Listener>();
  /** While the α mode is on: what `leaveAlpha` needs. */
  #kept: AlphaKept | null = null;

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
      alpha: { lock: false, moving: false },
      cool: { time: null, path: null, x0Moving: false },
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
  watch(keys: readonly WatchKey[], fn: Listener): () => void {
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
   * Moves the cut to T, clamped into the window, and clears `cool.time`; a value that is not a
   * number is ignored.
   */
  setCut(T: number): void {
    if (!Number.isFinite(T)) return;
    const next = clampCut(T, this.#state.window);
    if (next === this.#state.cut) {
      if (this.#state.cool.time !== null) this.#updateCool({ time: null });
      return;
    }
    const { params, diagram, cool } = this.#state;
    this.#update({ cut: next, ...alongCut(params, diagram, next), cool: { ...cool, time: null } });
  }

  /**
   * Puts the cooling point at time t on the cooling curve (Play, plan §9 phase 23): T from the
   * curve (`temperatureAt`), held at an arrest's T while it lasts. Only in the cooling mode.
   */
  setCoolTime(t: number): void {
    const { mode, cool, params, diagram } = this.#state;
    if (mode !== "cool" || !cool.path || !Number.isFinite(t)) return;
    const time = Math.min(cool.path.curve.duration, Math.max(0, t));
    const cut = clampCut(temperatureAt(cool.path.curve, time), this.#state.window);
    const along = cut === this.#state.cut ? {} : { cut, ...alongCut(params, diagram, cut) };
    this.#update({ ...along, cool: { ...cool, time } });
  }

  /**
   * Replaces the system, which must pass `validate`, and recomputes its diagram, even when it is
   * the same system, so that listeners can tell an applied system from other changes. With
   * `resetCut` the cut goes to the middle of the new window (a preset); otherwise it keeps its
   * value, clamped into the window. In the cooling mode the cut goes to the window's top
   * (`coolingStart`), where the cooling curve starts, either way. `scan`, the system's scan from
   * `checkSystem`, saves scanning it again; `diagram`, the system's diagram from the α mode's
   * cache, saves computing it. In the α mode the name follows the system's values (`alphaName`)
   * unless one is given; `alphaMoving` sets `alpha.moving`, which is otherwise kept.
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
      alphaMoving = this.#state.alpha.moving,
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
      alpha: { ...this.#state.alpha, moving: alphaMoving },
      cool: { ...this.#state.cool, time: null },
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
    const { diagram, cut, mode, cool, window } = this.#state;
    if (mode === "cool") {
      this.setCut(nextPathEvent(cool.path, cut)?.T ?? coolingStart(window));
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
   * Switches the mode (plan §9 phases 16, 19 and 23) through the transitions in ui/modes/:
   * between the Δg^M and the cooling mode only the mode changes, so the cut (the cooling point's
   * T) and X₀ are kept; entering the α mode keeps the state it leaves (`enterAlpha`), and leaving
   * it gives `viewState`. The Metastable toggle and the Labels button are the same in every mode.
   */
  setMode(mode: Mode): void {
    const from = this.#state.mode;
    if (mode === from) return;
    if (mode === "alpha") {
      const { state, kept } = enterAlpha(this.#state);
      this.#kept = kept;
      this.#update(state);
      return;
    }
    const next = this.viewState(mode);
    this.#kept = null;
    this.#update(next);
  }

  /**
   * The state that switching to `mode`, the Δg^M or the cooling mode, would give, without
   * switching (`enterCool`, `leaveCool` or `leaveAlpha`); a TDB or figure export (plan §9 phase
   * 20) writes `viewState("dg")`.
   */
  viewState(mode: "dg" | "cool"): Readonly<State> {
    const state = this.#state;
    if (state.mode === mode) return state;
    if (state.mode === "alpha") return leaveAlpha(state, this.#kept, mode);
    return mode === "cool" ? enterCool(state) : leaveCool(state);
  }

  /** Ticks or unticks the α mode's *Stay on the axes* box. */
  setAlphaLock(locked: boolean): void {
    if (locked !== this.#state.alpha.lock)
      this.#update({ alpha: { ...this.#state.alpha, lock: locked } });
  }

  /** Sets whether the α mode's knob or slider is moving (`AlphaState.moving`). */
  setAlphaMoving(moving: boolean): void {
    if (moving !== this.#state.alpha.moving)
      this.#update({ alpha: { ...this.#state.alpha, moving } });
  }

  /** Sets whether X₀ is being dragged (`CoolState.x0Moving`). */
  setX0Moving(moving: boolean): void {
    if (moving !== this.#state.cool.x0Moving) this.#updateCool({ x0Moving: moving });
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

  /** `#update` with `patch` applied to `cool`. */
  #updateCool(patch: Partial<CoolState>): void {
    this.#update({ cool: { ...this.#state.cool, ...patch } });
  }
}
