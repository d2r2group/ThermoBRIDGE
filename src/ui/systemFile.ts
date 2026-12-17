// The system as a file (plan §8 rows 17–18), adapted from pTerrain's ui/substanceFile.ts: the
// name it is applied with, the JSON file that Export writes and Import reads with the optional
// compound (§9 phase 13), and its download name. The share link's codec is in link.ts. No DOM
// here.

import type { Compound, Params } from "../physics/gibbs";
import type { PlotWindow } from "../physics/plotWindow";
import { PRESETS } from "../physics/presets";
import type { State } from "./state";
import type { Components } from "../physics/diagram";
import {
  cleanComponent,
  COMPOUND_KEYS,
  cutText,
  DEFAULT_COMPOUND,
  FIELDS,
  matchPreset,
  PARAM_KEYS,
  recordOf,
  WINDOW_KEYS,
} from "./systemFields";

/** A system as the panel applies it: its name, components, parameters, window and *auto* box. */
export interface SystemSpec {
  name: string;
  components: Components;
  params: Params;
  window: PlotWindow;
  /** Whether the window was applied with *auto* ticked, so that it is `autoWindow(params)`. */
  auto: boolean;
}

/** The applied system, which Export and Share write: not unapplied edits. */
export function appliedSystem({
  name,
  components,
  params,
  window,
  auto,
}: Readonly<State>): SystemSpec {
  return { name, components, params, window, auto };
}

/** What a parser returns: the value, or the first problem, for a one-line warning. */
export type Parsed<T> = { ok: true; value: T } | { ok: false; problem: string };

/** The longest name the Name field takes. */
export const NAME_MAX = 40;

/** The name of a system that has none. */
export const CUSTOM_NAME = "Custom";

/** Marks a name that would otherwise be a preset's label on a system that is not that preset. */
export const CLASH_SUFFIX = " (custom)";

/**
 * The name that is applied for `typed`: trimmed and cut to NAME_MAX code points, *Custom* if empty. A preset's
 * label, in any case, names only that preset: on the preset it applies as the label itself, and
 * on any other system with CLASH_SUFFIX, so an edit of a preset keeps its name but no longer
 * claims to be it.
 */
export function cleanName(
  typed: string,
  system: Pick<SystemSpec, "params" | "window" | "components">,
): string {
  const name = cutText(typed.trim(), NAME_MAX).trim() || CUSTOM_NAME;
  const owner = PRESETS.find((p) => p.label.toLowerCase() === name.toLowerCase());
  if (!owner) return name;
  if (matchPreset(system.params, system.window, system.components) === owner.id) return owner.label;
  return cutText(name, NAME_MAX - CLASH_SUFFIX.length).trim() + CLASH_SUFFIX;
}

const FORMAT = "thermobridge-system";
/** The version of the file's format, and of a link's (link.ts). */
export const VERSION = 1;

/** For a reader of the file, from the Parameters panel's fields; ignored on import. */
const UNITS = {
  ...recordOf(
    [...PARAM_KEYS, ...WINDOW_KEYS, "dhf", "dsf", "alphaG"] as const,
    (key) => FIELDS.find((f) => f.key === key)?.unit ?? "",
  ),
  Xc: "mole fraction of B",
};

/**
 * The system file: pretty-printed JSON in the model's units, with `compound` null for a system
 * without one.
 */
export function toSystemFile({ name, components, params, window, auto }: SystemSpec): string {
  const c = params.compound;
  const file = {
    format: FORMAT,
    version: VERSION,
    name,
    components: { A: components.A, B: components.B },
    params: Object.fromEntries(PARAM_KEYS.map((k) => [k, params[k]])),
    compound: c ? { Xc: c.Xc, dhf: c.dhf, dsf: c.dsf, width: c.width, alphaG: c.alphaG } : null,
    window: { Tmin: window.Tmin, Tmax: window.Tmax },
    autoWindow: auto,
    units: UNITS,
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);

/** The numbers under `keys` of `object`, or the first one that is missing or not finite. */
function numbers<K extends string>(
  object: unknown,
  path: string,
  keys: readonly K[],
): Parsed<Record<K, number>> {
  if (!isObject(object)) return { ok: false, problem: `${path} is missing` };
  const values: Partial<Record<K, number>> = {};
  for (const key of keys) {
    const x = object[key];
    if (typeof x !== "number" || !Number.isFinite(x)) {
      return { ok: false, problem: `${path}.${key} is missing or not a finite number` };
    }
    values[key] = x;
  }
  return { ok: true, value: values as Record<K, number> };
}

/**
 * A file's compound: none for an absent or null key, else its numbers and width. α_γ may be left
 * out for a line, which ignores it.
 */
function parseCompound(x: unknown): Parsed<Compound | null> {
  if (x === undefined || x === null) return { ok: true, value: null };
  if (!isObject(x)) return { ok: false, problem: "compound is not an object or null" };
  const { width } = x;
  if (width !== "line" && width !== "range") {
    return { ok: false, problem: 'compound.width is not "line" or "range"' };
  }
  const values = numbers(x, "compound", COMPOUND_KEYS);
  if (!values.ok) return values;
  let alphaG = DEFAULT_COMPOUND.alphaG;
  if (width === "range" || x.alphaG !== undefined) {
    const a = numbers(x, "compound", ["alphaG"] as const);
    if (!a.ok) return a;
    alphaG = a.value.alphaG;
  }
  return { ok: true, value: { ...values.value, width, alphaG } };
}

/** The system in a file's text, or the first problem with it; unknown keys are ignored. */
export function parseSystemFile(text: string): Parsed<SystemSpec> {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return { ok: false, problem: "it is not JSON" };
  }
  if (!isObject(file)) return { ok: false, problem: "it is not a JSON object" };
  if (file.format !== FORMAT) return { ok: false, problem: `its format is not "${FORMAT}"` };
  if (file.version !== VERSION) {
    return { ok: false, problem: `version ${JSON.stringify(file.version)} is not supported` };
  }
  if (typeof file.name !== "string") return { ok: false, problem: "its name is not a string" };
  if (!isObject(file.components)) return { ok: false, problem: "components is missing" };
  const { A, B } = file.components;
  if (typeof A !== "string") return { ok: false, problem: "components.A is not a string" };
  if (typeof B !== "string") return { ok: false, problem: "components.B is not a string" };
  const numeric = numbers(file.params, "params", PARAM_KEYS);
  if (!numeric.ok) return numeric;
  const compound = parseCompound(file.compound);
  if (!compound.ok) return compound;
  const params = withCompound(numeric.value, compound.value);
  const window = numbers(file.window, "window", WINDOW_KEYS);
  if (!window.ok) return window;
  if (typeof file.autoWindow !== "boolean") {
    return { ok: false, problem: "autoWindow is not true or false" };
  }
  return { ok: true, value: spec(file.name, A, B, params, window.value, file.autoWindow) };
}

/** `params` with `compound`, or without the key for none, as a preset without one has none. */
export function withCompound(params: Params, compound: Compound | null): Params {
  return compound ? { ...params, compound } : params;
}

/** A system with its names cleaned as Apply cleans them. */
export function spec(
  name: string,
  A: string,
  B: string,
  params: Params,
  window: PlotWindow,
  auto: boolean,
): SystemSpec {
  const components = { A: cleanComponent(A, "A"), B: cleanComponent(B, "B") };
  return {
    name: cleanName(name, { params, window, components }),
    components,
    params,
    window,
    auto,
  };
}

/**
 * The download name: the name reduced to letters, digits, `-` and `_` (after NFKD, so *α₁* gives
 * `α1`, and with spaces as `_`), or `system.json` if nothing is left.
 */
export function fileName(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^\p{L}\p{N}_-]/gu, "");
  return `${base || "system"}.json`;
}
