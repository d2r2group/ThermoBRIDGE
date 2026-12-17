// The α mode's sliders (plan §9 phases 17 and 19), in the box beside the pad (alphaPad.ts): the
// vertical T_m,B slider with its value beside the thumb and T_m,A under it, the line compound's
// X_c, Δh_f and Δs_f sliders, and on a narrow box the switch between the pad and the compound's
// sliders in its place.

import {
  ALPHA_COMPOUND,
  alphaFormula,
  DHF_MAX,
  DHF_MIN,
  DHF_STEP,
  DSF_MAX,
  DSF_MIN,
  DSF_STEP,
  TMB_MAX,
  TMB_MIN,
  TMB_STEP,
  XC_STOPS,
  xcStop,
  type AlphaCompound,
} from "./alphaPoint";
import { uniqueId } from "./dom";
import { formatX0, signed } from "./format";
import { perFrame } from "./schedule";
import { onHold } from "./valueInput";

/** X_c's spoken and shown value: its formula and X_B, "AB₃, X_B = 0.750". */
export const xcText = (Xc: number) => `${alphaFormula(Xc)}, X_B = ${formatX0(Xc)}`;

/** A range input with its label and its value beside the thumb (above it, lying flat). */
interface Slider {
  cell: HTMLDivElement;
  /** Shows `value` on the input, `text` beside its thumb and `spoken` to screen readers. */
  show(value: number, text: string, spoken: string): void;
}

/**
 * An upright range input (styles/alpha-controls.css lays the compound's flat on a narrow box) from
 * `min` to `max` in `step`, labelled by `html` and spoken as `name`, that calls `move` with each
 * input at most once per frame and `release` when it is let go (its `change`), and marks the plots
 * as held (`hold`) while a pointer holds it.
 */
function createSlider(
  className: string,
  html: string,
  name: string,
  [min, max, step]: readonly [number, number, number],
  move: (v: number) => void,
  release: () => void,
  hold: (on: boolean) => void,
): Slider {
  const id = uniqueId(`${className}-range`);
  const cell = document.createElement("div");
  cell.className = `alpha-slider ${className}`;
  const label = document.createElement("label");
  label.htmlFor = id;
  label.innerHTML = html;
  const track = document.createElement("div");
  track.className = "slider-track";
  const range = document.createElement("input");
  range.type = "range";
  range.id = id;
  range.min = String(min);
  range.max = String(max);
  range.step = String(step);
  range.setAttribute("aria-label", name);
  const value = document.createElement("output");
  value.htmlFor.add(id);
  value.setAttribute("aria-hidden", "true");
  track.append(range, value);
  cell.append(label, track);

  const moves = perFrame(move);
  range.addEventListener("input", () => moves.push(range.valueAsNumber));
  // Let go anywhere: the pointer may leave the slider before it is released.
  onHold(range, hold);
  range.addEventListener("change", () => {
    moves.flush();
    release();
  });
  return {
    cell,
    show(v, text, spoken) {
      range.value = String(v);
      range.setAttribute("aria-valuetext", spoken);
      value.textContent = text;
      track.style.setProperty("--f", String((v - min) / (max - min)));
    },
  };
}

/** The callbacks of a slider: each input at most once per frame, the release, and a hold. */
interface SliderCalls {
  release: () => void;
  hold: (on: boolean) => void;
}

/** The T_m,B slider, with T_m,A's note under it, which calls `move` with T_m,B. */
export function createTmbSlider(move: (TmB: number) => void, { release, hold }: SliderCalls) {
  const tmb = createSlider(
    "tmb-input",
    "<i>T</i><sub>m,B</sub> (K)",
    "Melting point of B, T_m,B (K)",
    [TMB_MIN, TMB_MAX, TMB_STEP],
    move,
    release,
    hold,
  );
  const note = document.createElement("p");
  note.className = "tmb-note";
  note.innerHTML = "<i>T</i><sub>m,A</sub> = 800 K";
  tmb.cell.append(note);
  return { cell: tmb.cell, show: (TmB: number) => tmb.show(TmB, String(TmB), `${TmB} K`) };
}

/** The compound's sliders (§9 phase 19): X_c over its stops' indices, Δh_f and Δs_f. */
export function createCompoundSliders(
  move: (patch: Partial<AlphaCompound>) => void,
  { release, hold }: SliderCalls,
) {
  const cell = document.createElement("div");
  cell.className = "alpha-compound";
  cell.setAttribute("role", "group");
  cell.setAttribute("aria-label", "Line compound sliders");
  const xc = createSlider(
    "xc",
    "<i>X</i><sub>c</sub>",
    "Composition of the compound, X_c",
    [0, XC_STOPS.length - 1, 1],
    (k) => move({ Xc: XC_STOPS[k]! }),
    release,
    hold,
  );
  const dhf = createSlider(
    "dhf",
    'Δ<i>h</i><sub>f</sub><span class="unit"><br>(kJ/mol)</span>',
    "Formation enthalpy of the compound, Δh_f (kJ/mol)",
    [DHF_MIN, DHF_MAX, DHF_STEP],
    (v) => move({ dhf: v }),
    release,
    hold,
  );
  const dsf = createSlider(
    "dsf",
    'Δ<i>s</i><sub>f</sub><span class="unit"><br>(J/(mol·K))</span>',
    "Formation entropy of the compound, Δs_f (J/(mol·K))",
    [DSF_MIN, DSF_MAX, DSF_STEP],
    (v) => move({ dsf: v }),
    release,
    hold,
  );
  cell.append(xc.cell, dhf.cell, dsf.cell);
  return {
    cell,
    show(c: AlphaCompound) {
      xc.show(xcStop(c.Xc), alphaFormula(c.Xc), xcText(c.Xc));
      dhf.show(c.dhf, signed(c.dhf), `${signed(c.dhf)} kJ/mol`);
      dsf.show(c.dsf, signed(c.dsf), `${signed(c.dsf)} J/(mol·K)`);
    },
  };
}

/** What a narrow box (`compound-swap`) shows in the pad's place while there is a compound. */
export type PadView = "pad" | "compound";

/** On a narrow box, the switch between the pad and the compound's sliders, which calls `pick`. */
export function createViewSwitch(pick: (view: PadView) => void) {
  const element = document.createElement("div");
  element.className = "alpha-view";
  element.setAttribute("role", "radiogroup");
  element.setAttribute("aria-label", "Show in the pad's place");
  const group = uniqueId("alpha-view");
  const views = (["pad", "compound"] as const).map((v) => {
    const option = document.createElement("label");
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = group;
    radio.value = v;
    const text = document.createElement("span");
    option.append(radio, text);
    element.append(option);
    radio.addEventListener("change", () => pick(v));
    return { v, radio, text };
  });
  const [pad, compound] = views as [(typeof views)[number], (typeof views)[number]];
  pad.text.textContent = "α";
  pad.radio.setAttribute("aria-label", "α pad");
  // Until there is a compound (and in About's copy), c1's.
  compound.text.textContent = alphaFormula(ALPHA_COMPOUND.Xc);
  return {
    element,
    /** Checks `view`'s radio, and names the compound's after `c`. */
    show(view: PadView, c: AlphaCompound | null) {
      for (const { v, radio } of views) radio.checked = v === view;
      if (!c) return;
      compound.text.textContent = alphaFormula(c.Xc);
      compound.radio.setAttribute("aria-label", `${alphaFormula(c.Xc)} sliders`);
    },
  };
}
