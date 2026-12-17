// The cooling mode's slider row (plan §9 phase 23, §10.4 items 7 and 9): under the diagram where
// the panels sit beside it and the column moves below, otherwise at the top of the side column,
// where the other modes keep their cut input (coolingLayout.ts moves it). It holds X₀'s slider and
// number field, the lever readout's (valueInput.ts `createX0Input`), Play/Pause and Restart; a
// drag of the slider holds the microstructure until the release (`State.x0Moving`) and is pulled
// slightly onto the invariants' compositions. Play moves the cooling point at the curve's own
// time, so that it rests at each arrest for as long as the arrest lasts, the whole path in
// PATH_MS; it starts from the current T (from the top if T is at the bottom), and stops at the
// bottom, on Pause, on a press or key on the diagram, on any move of the point or X₀ that is not
// its own, and on a switch of mode. Restart puts the point at the top without playing.

import { setLabel } from "./buttons";
import { invariantXs, snapX } from "./cutDrag";
import { X0_MAGNET_PX } from "./geometry";
import { timeAt } from "../physics/enthalpy";
import { PAUSE, PLAY, RESTART } from "./icons";
import { coolingStart, type Store } from "./state";
import { createX0Input } from "./valueInput";

/** How long Play takes over the whole path, ms (§10.4 item 7). */
export const PATH_MS = 10_000;
/** The longest wall-clock step of one Play frame, ms. */
export const MAX_STEP_MS = 100;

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
  // A drag of the slider holds the microstructure until the release (`State.x0Moving`), and is
  // pulled slightly onto the invariants' compositions, as the diagram's X₀ triangle is.
  const x0 = createX0Input(row, store, {
    idPrefix: "cool-x0-range",
    onHold: (held) => store.setX0Moving(held),
    snap: (X, width) =>
      snapX(
        X,
        invariantXs(store.state.diagram.scan.events, store.state.window),
        width,
        X0_MAGNET_PX,
      ),
  });
  const play = document.createElement("button");
  play.type = "button";
  play.className = "btn cooling-play";
  const restart = document.createElement("button");
  restart.type = "button";
  restart.className = "btn cooling-restart";
  setLabel(restart, RESTART, "Restart");
  restart.title = "Put the cooling point back at the top of the window";
  row.append(play, restart);
  plots.append(row);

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
    x0.sync();
    play.disabled = store.state.cooling === null;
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
