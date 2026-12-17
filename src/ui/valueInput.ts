// The value rows the modes share (plan §13.2 CR5): a label, an optional range input and a number
// field, for T* (controls.ts), X₀ in the lever readout (leverControls.ts) and in the cooling
// mode's slider row (coolingControls.ts), and the α mode's value fields (alphaPad.ts). The range
// applies each input; the number field applies on Enter or when it is left, and shows what was
// typed if that was taken as it is, else the value it became. While the field is in use the
// value is not written back into it. `onHold` tells when a pointer holds an element until it is
// let go anywhere.

import { uniqueId } from "./dom";
import { formatX0 } from "./format";
import type { Store } from "./state";

/** Calls `cb(true)` when a pointer goes down on `el`, and `cb(false)` when it is let go anywhere. */
export function onHold(el: HTMLElement, cb: (held: boolean) => void): void {
  el.addEventListener("pointerdown", () => {
    cb(true);
    // The pointer may leave the element before it is released.
    const end = () => {
      for (const type of ["pointerup", "pointercancel"]) window.removeEventListener(type, end);
      cb(false);
    };
    for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, end);
  });
}

/** A bound: fixed, or read at each sync (T*'s follow the window). */
type Bound = number | (() => number);
const boundOf = (b: Bound) => (typeof b === "number" ? b : b());

/** A range input's thumb, the browsers' 16 px (as alpha-controls.css has it), CSS px. */
const RANGE_THUMB = 16;

export interface ValueInputOptions {
  /** The label's content, as HTML. */
  label: string;
  /** The range's name; the number field's adds ", typed value". Without a range, the field's. */
  ariaLabel: string;
  /** The prefix of the range's id, which the label points to. */
  idPrefix?: string;
  /** The number field's `name`. */
  name?: string;
  min: Bound;
  max: Bound;
  /** The range's step, or null for a number field alone. */
  rangeStep: number | "any" | null;
  numberStep: number | "any";
  /** The value as the field shows it. */
  format: (v: number) => string;
  /** The range's spoken value; `format`'s by default. */
  spoken?: (v: number) => string;
  /** The value now, or null where there is none (a hidden row). */
  read: () => number | null;
  /** Applies a value from the range or the field; the field shows `read()` after it. */
  apply: (v: number) => void;
  /** Called with true while a pointer holds the range, and false when it is let go. */
  onHold?: (held: boolean) => void;
  /**
   * Applied to the range's value while a pointer drags it (not a key's or the field's), given the
   * range's width, CSS px, for a slight magnet; none by default.
   */
  snap?: (v: number, width: number) => number;
}

export interface ValueInput {
  /** With a range, the label beside it; without, the row: the label around the field. */
  label: HTMLLabelElement;
  range: HTMLInputElement | null;
  number: HTMLInputElement;
  /** Shows the value now: on the range, and on the field unless it is in use. */
  sync(): void;
}

/**
 * Appends the row to `container`: with a range, the label, the range and the field; without, a
 * label around the label's text and the field.
 */
export function createValueInput(container: HTMLElement, opts: ValueInputOptions): ValueInput {
  const label = document.createElement("label");
  const number = document.createElement("input");
  number.type = "number";
  number.className = "field-input";
  number.step = String(opts.numberStep);
  number.inputMode = "decimal";
  if (opts.name) number.name = opts.name;
  let range: HTMLInputElement | null = null;
  if (opts.rangeStep === null) {
    const text = document.createElement("span");
    text.innerHTML = opts.label;
    number.setAttribute("aria-label", opts.ariaLabel);
    label.append(text, number);
    container.append(label);
  } else {
    label.innerHTML = opts.label;
    range = document.createElement("input");
    range.type = "range";
    range.step = String(opts.rangeStep);
    range.id = uniqueId(opts.idPrefix ?? "value-range");
    range.setAttribute("aria-label", opts.ariaLabel);
    label.htmlFor = range.id;
    number.setAttribute("aria-label", `${opts.ariaLabel}, typed value`);
    container.append(label, range, number);
    const r = range;
    let held = false;
    const snap = opts.snap;
    r.addEventListener("input", () => {
      const v = r.valueAsNumber;
      // The thumb's centre travels the track less one thumb, as a fraction of which the pull is.
      opts.apply(held && snap ? snap(v, r.clientWidth - RANGE_THUMB) : v);
    });
    onHold(r, (h) => {
      held = h;
      opts.onHold?.(h);
    });
  }

  // A value that is not a number shows the value again; one that is changed (clamped, rounded)
  // shows what it became. Otherwise the field keeps what was typed.
  number.addEventListener("change", () => {
    const raw = number.value;
    const typed = number.valueAsNumber;
    if (!Number.isNaN(typed)) opts.apply(typed);
    const v = opts.read();
    number.value = v === typed ? raw : v === null ? "" : opts.format(v);
  });

  const spoken = opts.spoken ?? opts.format;
  const sync = () => {
    const min = String(boundOf(opts.min));
    const max = String(boundOf(opts.max));
    number.min = min;
    number.max = max;
    const v = opts.read();
    if (range) {
      range.min = min;
      range.max = max;
      if (v !== null) {
        range.value = String(v);
        range.setAttribute("aria-valuetext", spoken(v));
      }
    }
    if (document.activeElement !== number) number.value = v === null ? "" : opts.format(v);
  };
  sync();
  return { label, range, number, sync };
}

/**
 * The X₀ row both the lever readout and the cooling mode use, in `container`: 0 to 1, the range
 * in any step and the field in 0.001, the lever's (§10.4 item 11). The caller syncs it.
 */
export function createX0Input(
  container: HTMLElement,
  store: Store,
  opts: {
    idPrefix: string;
    onHold?: (held: boolean) => void;
    snap?: (v: number, width: number) => number;
  },
): ValueInput {
  return createValueInput(container, {
    label: "<i>X</i><sub>0</sub>",
    ariaLabel: "Overall composition X₀, mole fraction of B",
    idPrefix: opts.idPrefix,
    min: 0,
    max: 1,
    rangeStep: "any",
    numberStep: 0.001,
    format: formatX0,
    read: () => store.state.X0,
    apply: (v) => store.setX0(v),
    ...(opts.onHold ? { onHold: opts.onHold } : {}),
    ...(opts.snap ? { snap: opts.snap } : {}),
  });
}
