// The α mode's values as number fields (plan §9 phases 17 and 19): in the side column, where the
// cut's slider and field were, or the α and T_m,B ones in the box's empty column, while there is
// no compound and they fit (alphaPad.ts).

import { typedPoint, type AlphaField } from "./alphaKnob";
import {
  ALPHA_MAX,
  ALPHA_STEP,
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
  type AlphaPoint,
} from "./alphaPoint";
import { createValueInput } from "./valueInput";
import { formatX0 } from "./format";

/** The fields: each one's key, label, spoken name, step and range. */
const FIELDS: readonly {
  field: AlphaField;
  html: string;
  name: string;
  step: number | "any";
  range: readonly [number, number];
}[] = [
  {
    field: "alphaS",
    html: '<i>α</i><sub>s</sub><span class="unit"> (kJ/mol)</span>',
    name: "α_s (kJ/mol)",
    step: ALPHA_STEP,
    range: [-ALPHA_MAX, ALPHA_MAX],
  },
  {
    field: "alphaL",
    html: '<i>α</i><sub>l</sub><span class="unit"> (kJ/mol)</span>',
    name: "α_l (kJ/mol)",
    step: ALPHA_STEP,
    range: [-ALPHA_MAX, ALPHA_MAX],
  },
  {
    field: "TmB",
    html: '<i>T</i><sub>m,B</sub><span class="unit"> (K)</span>',
    name: "T_m,B (K)",
    step: TMB_STEP,
    range: [TMB_MIN, TMB_MAX],
  },
  // The compound's, shown while it is there; X_c is typed as a number and goes to the nearest
  // stop.
  {
    field: "Xc",
    html: "<i>X</i><sub>c</sub>",
    name: "X_c",
    step: "any",
    range: [XC_STOPS[0]!, XC_STOPS.at(-1)!],
  },
  {
    field: "dhf",
    html: "Δ<i>h</i><sub>f</sub> (kJ/mol)",
    name: "Δh_f (kJ/mol)",
    step: DHF_STEP,
    range: [DHF_MIN, DHF_MAX],
  },
  {
    field: "dsf",
    html: "Δ<i>s</i><sub>f</sub> (J/(mol·K))",
    name: "Δs_f (J/(mol·K))",
    step: DSF_STEP,
    range: [DSF_MIN, DSF_MAX],
  },
];

/** A field's value at `p`, or null for a compound field without a compound. */
function fieldValue(field: AlphaField, p: AlphaPoint): number | null {
  if (field === "alphaS" || field === "alphaL" || field === "TmB") return p[field];
  return p.compound ? p.compound[field] : null;
}

/** The fields' hooks into the pad: its position, the lock, and a move. */
export interface FieldHooks {
  point: () => AlphaPoint;
  locked: () => boolean;
  go: (next: AlphaPoint) => void;
}

/**
 * Builds the fields in `column`, after the cut's field, with a home for the α and T_m,B ones in
 * `box`. Enter or leaving a field applies it; a value that is not a number shows the last again.
 * `sync(fit)` shows the fields of the position, the α and T_m,B ones in the box where `fit` and
 * there is no compound.
 */
export function createAlphaFields(
  column: HTMLElement,
  box: HTMLElement,
  { point, locked, go }: FieldHooks,
): { sync(fit: boolean): void } {
  const inputs = document.createElement("div");
  inputs.className = "alpha-inputs";
  inputs.setAttribute("role", "group");
  inputs.setAttribute("aria-label", "α mode values");
  const numbers = FIELDS.map(({ field, html, name, step, range: [min, max] }) => {
    const input = createValueInput(inputs, {
      label: html,
      ariaLabel: name,
      name: field,
      min,
      max,
      rangeStep: null,
      numberStep: step,
      // X_c to 3 places.
      format: field === "Xc" ? formatX0 : String,
      read: () => fieldValue(field, point()),
      apply: (v) => {
        const next = typedPoint(field, v, point(), locked());
        if (next) go(next);
      },
    });
    return { field, row: input.label, number: input.number, sync: input.sync };
  });
  const cutInput = column.querySelector(".cut-input");
  if (cutInput) cutInput.after(inputs);
  else column.prepend(inputs);
  // Without a compound the box's empty column holds the α and T_m,B fields, where they fit.
  const boxFields = document.createElement("div");
  boxFields.className = "alpha-box-fields";
  boxFields.setAttribute("role", "group");
  boxFields.setAttribute("aria-label", "α mode values");
  boxFields.hidden = true;
  box.append(boxFields);
  const moving = numbers.slice(0, 3);
  let fits = false;
  /** Puts the α and T_m,B fields in the box or the side column, but not while one is in use. */
  const place = (inBox: boolean) => {
    const home = inBox ? boxFields : inputs;
    if (moving.some(({ row }) => row.parentElement === home)) return;
    if (moving.some(({ number }) => document.activeElement === number)) return;
    if (inBox) boxFields.append(...moving.map(({ row }) => row));
    else inputs.prepend(...moving.map(({ row }) => row));
    boxFields.hidden = !inBox;
    inputs.hidden = inBox;
  };
  /** Where the fields belong now: in the box while there is no compound and they fit. */
  const inBox = () => point().compound === null && fits;
  // One kept in place while in use goes once it is left.
  for (const { number } of moving) number.addEventListener("blur", () => place(inBox()));
  return {
    sync(fit) {
      fits = fit;
      place(inBox());
      for (const { field, row, sync } of numbers) {
        row.hidden = fieldValue(field, point()) === null;
        sync();
      }
    },
  };
}
