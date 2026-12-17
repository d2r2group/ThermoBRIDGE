// The cooling mode's slider row (plan §9 phase 23, §10.4 items 7 and 9): under the diagram where
// the panels sit beside it and the column moves below, otherwise at the top of the side column,
// where the other modes keep their cut input (coolingLayout.ts moves it). It holds X₀'s slider
// (0–1 in steps of 0.005) and number field, Play/Pause and Restart; a drag of the slider holds
// the microstructure until the release (`State.x0Moving`). The slider shows X₀ rounded to its
// step but leaves the stored X₀ as it is until it is moved itself, so that a lever value of
// 0.3172 survives a switch of mode. Play moves the cooling point at the curve's own time, so that
// it rests at each arrest for as long as the arrest lasts, the whole path in PATH_MS; it starts
// from the current T (from the top if T is at the bottom), and stops at the bottom, on Pause, on
// a press or key on the diagram, on any move of the point or X₀ that is not its own, and on a
// switch of mode. Restart puts the point at the top without playing.

import { setLabel } from "./buttons";
import { timeAt } from "../physics/enthalpy";
import { PAUSE, PLAY, RESTART } from "./icons";
import { coolingStart, type Store } from "./state";
import { uniqueId } from "./dom";

/** How long Play takes over the whole path, ms (§10.4 item 7). */
export const PATH_MS = 10_000;
/** The longest wall-clock step of one Play frame, ms. */
export const MAX_STEP_MS = 100;
/** The X₀ slider's step. */
export const X0_STEP = 0.005;

/** Keys that move focus or only modify another, which do not stop Play. */
const PASSIVE_KEYS = new Set(["Tab", "Shift", "Control", "Alt", "Meta"]);

/** The row's controls, for main.ts to stop Play from the diagram. */
export interface CoolingControls {
  /** The row, for coolingLayout.ts to place. */
  row: HTMLElement;
  /** Stops Play on a press or key in `element` (the diagram). */
  stopOn(element: HTMLElement): void;
}

/** Appends the row to `plots`, under the two plots. */
export function createCoolingControls(plots: HTMLElement, store: Store): CoolingControls {
  const row = document.createElement("div");
  row.className = "cooling-row";
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "Cooling");
  const label = document.createElement("label");
  const x = document.createElement("i");
  x.textContent = "X";
  const sub = document.createElement("sub");
  sub.textContent = "0";
  label.append(x, sub);
  const range = document.createElement("input");
  range.type = "range";
  range.min = "0";
  range.max = "1";
  range.step = String(X0_STEP);
  range.id = uniqueId("cool-x0-range");
  range.setAttribute("aria-label", "Overall composition X₀, mole fraction of B");
  label.htmlFor = range.id;
  const number = document.createElement("input");
  number.type = "number";
  number.className = "field-input";
  number.min = "0";
  number.max = "1";
  number.step = "any";
  number.inputMode = "decimal";
  number.setAttribute("aria-label", "Overall composition X₀, mole fraction of B, typed value");
  const play = document.createElement("button");
  play.type = "button";
  play.className = "btn cooling-play";
  const restart = document.createElement("button");
  restart.type = "button";
  restart.className = "btn cooling-restart";
  setLabel(restart, RESTART, "Restart");
  restart.title = "Put the cooling point back at the top of the window";
  row.append(label, range, number, play, restart);
  plots.append(row);

  range.addEventListener("input", () => store.setX0(range.valueAsNumber));
  // A drag of the slider holds the microstructure until the release (`State.x0Moving`).
  range.addEventListener("pointerdown", () => {
    store.setX0Moving(true);
    const end = () => {
      for (const type of ["pointerup", "pointercancel"]) window.removeEventListener(type, end);
      store.setX0Moving(false);
    };
    for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, end);
  });
  // As the lever's field: a value that is not a number shows X₀ again, one outside [0, 1] where it
  // was clamped to.
  number.addEventListener("change", () => {
    const raw = number.value;
    const typed = number.valueAsNumber;
    store.setX0(typed);
    const { X0 } = store.state;
    number.value = X0 === typed ? raw : X0.toFixed(3);
  });

  // ---- Play.
  let frame = 0;
  let last = 0;
  let time = 0;
  /** Whether the store's change is Play's own, which does not stop it. */
  let own = false;
  const playing = () => frame !== 0;

  const showPlay = () => {
    const on = playing();
    setLabel(play, on ? PAUSE : PLAY, on ? "Pause" : "Play");
    play.setAttribute("aria-pressed", String(on));
    play.title = on
      ? "Pause the cooling"
      : "Cool from this temperature at the curve's own pace, pausing at each arrest";
  };
  const stop = () => {
    if (!playing()) return;
    cancelAnimationFrame(frame);
    frame = 0;
    showPlay();
  };
  const moveTo = (t: number) => {
    own = true;
    try {
      store.setCoolTime(t);
    } finally {
      own = false;
    }
  };
  const step = (now: number) => {
    const curve = store.state.cooling?.curve;
    if (!curve) return stop();
    // A hidden tab pauses the frames: on return, Play goes on from where it was (B16).
    time += (Math.min(now - last, MAX_STEP_MS) / PATH_MS) * curve.duration;
    last = now;
    if (time >= curve.duration) {
      moveTo(curve.duration);
      stop();
      return;
    }
    moveTo(time);
    frame = requestAnimationFrame(step);
  };
  const start = () => {
    const { cooling, cut, window, coolTime } = store.state;
    if (!cooling) return;
    const { curve } = cooling;
    time = coolTime ?? timeAt(curve, cut);
    if (cut <= window.Tmin || time >= curve.duration) time = 0;
    last = performance.now();
    moveTo(time);
    frame = requestAnimationFrame(step);
    showPlay();
  };
  play.addEventListener("click", () => (playing() ? stop() : start()));
  restart.addEventListener("click", () => {
    stop();
    store.setCut(coolingStart(store.state.window));
  });

  const sync = () => {
    const { X0, cooling } = store.state;
    range.value = String(X0);
    range.setAttribute("aria-valuetext", X0.toFixed(3));
    if (document.activeElement !== number) number.value = X0.toFixed(3);
    play.disabled = cooling === null;
  };
  showPlay();
  sync();
  store.watch(["mode", "cut", "coolTime", "X0", "diagram"], () => {
    if (!own && playing()) stop();
  });
  store.watch(["X0", "cooling"], sync);

  return {
    row,
    stopOn(element) {
      element.addEventListener("pointerdown", stop, { capture: true });
      element.addEventListener(
        "keydown",
        (event) => {
          if (!PASSIVE_KEYS.has(event.key)) stop();
        },
        { capture: true },
      );
    },
  };
}
