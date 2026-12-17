// Opening a share link (plan §8 row 19): its system is imported as Import would, and its view, the
// cut and the lever rule's X₀, is set once the system applies, in the Δg^M mode. A link to the α
// mode (§9 phase 18) then enters it at that system, with *Stay on the axes* as the link has it; one
// to the cooling mode (phase 23) enters that mode at the link's cooling point. A link without
// either leaves the α mode for the Δg^M mode and otherwise keeps the mode, so that in the cooling
// mode the new system starts at the window's top. A link whose system does not apply leaves the
// mode as it was and opens Parameters on the issues (B19, plan §13.1). `shareUrl` writes the link
// that Share copies and that a figure export records, with the link's codec, `toLink` and
// `parseLink` (§8 row 19), which writes and reads its short positional fragment. The codec
// itself has no DOM.

import { autoWindow } from "../physics/autoWindow";
import type { Compound } from "../physics/gibbs";
import { PRESETS, type PresetId } from "../physics/presets";
import { invariantXs, snapT } from "./cutDrag";
import { markedPointsOf } from "./diagram/eventMarkers";
import type { State, Store } from "./state";
import {
  COMPOUND_KEYS,
  DEFAULT_COMPOUND,
  matchPreset,
  PARAM_KEYS,
  prepareSystem,
  WINDOW_KEYS,
} from "./systemFields";
import {
  appliedSystem,
  spec,
  VERSION,
  withCompound,
  type Parsed,
  type SystemSpec,
} from "./systemFile";
import type { SystemPanel } from "./systemPanel";

/** The view a link opens on: the cut T* (K), and the lever rule's X₀ while it is on. */
export interface View {
  cut: number;
  X0?: number;
}

/** A link that opens in the α mode (plan §9 phase 18), with *Stay on the axes* ticked or not. */
export interface AlphaTail {
  alpha: { locked: boolean };
}

/** A link that opens in the cooling mode (plan §9 phase 23), at the cooling point's T and X₀. */
export interface CoolTail {
  cool: { T: number; X0: number };
}

/**
 * What a link carries after its system: the Δg^M mode's view, or the α or the cooling mode in
 * place of one.
 */
export type LinkTail = View | AlphaTail | CoolTail;

/** Whether `tail` opens the α mode. */
export const isAlphaTail = (tail: LinkTail): tail is AlphaTail => "alpha" in tail;

/** Whether `tail` opens the cooling mode. */
export const isCoolTail = (tail: LinkTail): tail is CoolTail => "cool" in tail;

/** A number in a link: its shortest exact form, with a leading `0.` cut to `.`. */
function linkNumber(x: number): string {
  return String(x).replace(/^(-?)0\./, "$1.");
}

/** The significant figures of a view value in a link (T* or X₀). */
const VIEW_FIGURES = 4;

/** A view value in a link (T* or X₀): `VIEW_FIGURES` significant figures. */
function linkView(x: number): string {
  return linkNumber(Number(x.toPrecision(VIEW_FIGURES)));
}

/**
 * Half the last digit of a linked view value (T or X₀): how far the link may have rounded it,
 * 0.05 K below 1000 K and 0.5 K from there, 0.00005 for X₀ from 0.1 (B13, plan §13.3 item 1).
 */
export function linkTolerance(T: number): number {
  if (T === 0 || !Number.isFinite(T)) return 0;
  return 0.5 * 10 ** (Math.floor(Math.log10(Math.abs(T))) + 1 - VIEW_FIGURES);
}

/** A decimal number as `String` writes it, or as typed, with or without the leading 0. */
const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

/**
 * The preset that `system` is in parameters, components and, unless `alpha`, window and name, or
 * null.
 */
function presetOf(system: SystemSpec, alpha = false): PresetId | null {
  const id = matchPreset(system.params, alpha ? null : system.window, system.components);
  if (!id) return null;
  return alpha || PRESETS.find((p) => p.id === id)?.label === system.name ? id : null;
}

/**
 * The fragment of a share link, with its `#`: a preset's id when parameters, window, components
 * and name are the preset's, otherwise `1,<name>,<A>,<B>,<6 parameters>[,<Tmin>,<Tmax>]`, the
 * window left out when it is automatic, and with a compound `;C,<X_c>,<Δh_f>,<Δs_f>,<α_γ or l>`
 * (`l` for a line); then `;T,<T*>` and, while the lever rule is on, `;X,<X₀>` for the view, or
 * `;A` for the α mode, `;A,l` with *Stay on the axes* ticked, or `;P,<T>,<X₀>` for the cooling
 * mode at that cooling point (not `;C`, which marks a compound). A link to the α mode gives a
 * preset's id whatever the name and window, since that mode names its systems from their values
 * and sets its own window.
 */
export function toLink(system: SystemSpec, tail?: LinkTail): string {
  const { name, components, params, window, auto } = system;
  const alpha = tail && isAlphaTail(tail) ? tail.alpha : null;
  let text: string | null = presetOf(system, alpha !== null);
  if (!text) {
    const c = params.compound;
    const numbers = [
      ...PARAM_KEYS.map((k) => params[k]),
      ...(auto ? [] : [window.Tmin, window.Tmax]),
    ];
    text = [
      String(VERSION),
      ...[name, components.A, components.B].map(encodeURIComponent),
      ...numbers.map(linkNumber),
    ].join(",");
    if (c) {
      const last = c.width === "line" ? "l" : linkNumber(c.alphaG);
      text += `;C,${[...COMPOUND_KEYS.map((k) => linkNumber(c[k])), last].join(",")}`;
    }
  }
  if (alpha) text += alpha.locked ? ";A,l" : ";A";
  else if (tail && isCoolTail(tail)) {
    text += `;P,${linkView(tail.cool.T)},${linkView(tail.cool.X0)}`;
  } else if (tail && !isAlphaTail(tail)) {
    text += `;T,${linkView(tail.cut)}`;
    if (tail.X0 !== undefined) text += `;X,${linkView(tail.X0)}`;
  }
  return `#${text}`;
}

function linkValue(text: string, label: string): Parsed<number> {
  const x = Number(text);
  if (!NUMBER.test(text) || !Number.isFinite(x)) {
    return { ok: false, problem: `${label} is not a finite number` };
  }
  return { ok: true, value: x };
}

/** The numbers `texts` under `keys`, one each, or the first that is not a finite number. */
function linkValues<K extends string>(
  texts: readonly string[],
  keys: readonly K[],
): Parsed<Record<K, number>> {
  const values: Partial<Record<K, number>> = {};
  for (const [k, text] of texts.entries()) {
    const key = keys[k] as K;
    const x = linkValue(text, key);
    if (!x.ok) return x;
    values[key] = x.value;
  }
  return { ok: true, value: values as Record<K, number> };
}

/** The α mode's part of a link: `A`, or `A,l` with *Stay on the axes* ticked. */
function parseAlpha(part: string): Parsed<AlphaTail> {
  if (part === "A") return { ok: true, value: { alpha: { locked: false } } };
  if (part === "A,l") return { ok: true, value: { alpha: { locked: true } } };
  return { ok: false, problem: "its α mode is not A or A,l" };
}

/** X₀ in a link, between 0 and 1. */
function linkX0(text: string): Parsed<number> {
  const X0 = linkValue(text, "X₀");
  if (!X0.ok) return X0;
  if (X0.value < 0 || X0.value > 1) return { ok: false, problem: "X₀ is not between 0 and 1" };
  return X0;
}

/** The cooling mode's part of a link: `P,<T>,<X₀>`. */
function parseCool(part: string): Parsed<CoolTail> {
  const items = part.split(",");
  if (items.length !== 3) return { ok: false, problem: "its cooling mode is not P,<T>,<X₀>" };
  const [, Ttext, X0text] = items as [string, string, string];
  const T = linkValue(Ttext, "the cooling point's T");
  if (!T.ok) return T;
  const X0 = linkX0(X0text);
  if (!X0.ok) return X0;
  return { ok: true, value: { cool: { T: T.value, X0: X0.value } } };
}

/**
 * What follows a link's system: `A` or `A,l`, `P,<T>,<X₀>`, or the view, `T,<T*>` then optionally
 * `X,<X₀>`.
 */
function parseTail(parts: readonly string[]): Parsed<LinkTail | undefined> {
  if (parts.length === 0) return { ok: true, value: undefined };
  const has = (letter: string) => parts.some((part) => part.split(",")[0] === letter);
  if (has("C")) return { ok: false, problem: "the compound must follow the system" };
  if (has("P")) {
    if (has("A")) return { ok: false, problem: "it has both the α mode and the cooling mode" };
    if (parts.length > 1) return { ok: false, problem: "it has both a view and the cooling mode" };
    return parseCool(parts[0] as string);
  }
  if (has("A")) {
    if (parts.length > 1) return { ok: false, problem: "it has both a view and the α mode" };
    return parseAlpha(parts[0] as string);
  }
  const [cutPart, leverPart] = parts as [string, string | undefined];
  const cutItems = cutPart.split(",");
  if (cutItems.length !== 2 || cutItems[0] !== "T") {
    return { ok: false, problem: "its view is not T,<T*>" };
  }
  const cut = linkValue(cutItems[1] as string, "the cut");
  if (!cut.ok) return cut;
  if (leverPart === undefined) return { ok: true, value: { cut: cut.value } };
  const leverItems = leverPart.split(",");
  if (leverItems.length !== 2 || leverItems[0] !== "X") {
    return { ok: false, problem: "its lever rule is not X,<X₀>" };
  }
  const X0 = linkX0(leverItems[1] as string);
  if (!X0.ok) return X0;
  return { ok: true, value: { cut: cut.value, X0: X0.value } };
}

/** A link's compound part, `C,<X_c>,<Δh_f>,<Δs_f>,<α_γ or l>`. */
function parseLinkCompound(part: string): Parsed<Compound> {
  const items = part.split(",");
  if (items.length !== 5) {
    return { ok: false, problem: `its compound has ${items.length - 1} values, not 4` };
  }
  const values = linkValues(items.slice(1, 4), COMPOUND_KEYS);
  if (!values.ok) return values;
  const { Xc, dhf, dsf } = values.value;
  const last = items[4] as string;
  if (last === "l") {
    return { ok: true, value: { Xc, dhf, dsf, width: "line", alphaG: DEFAULT_COMPOUND.alphaG } };
  }
  const alphaG = linkValue(last, "α_γ");
  if (!alphaG.ok) return { ok: false, problem: "its compound's width is not l or a number" };
  return { ok: true, value: { Xc, dhf, dsf, width: "range", alphaG: alphaG.value } };
}

/**
 * The system in a link's fragment (with or without its `#`) and its view, or `alpha` or `cool` for
 * a link that opens the α or the cooling mode; or the first problem.
 */
export function parseLink(fragment: string): Parsed<{
  system: SystemSpec;
  view?: View;
  alpha?: AlphaTail["alpha"];
  cool?: CoolTail["cool"];
}> {
  const text = fragment.replace(/^#/, "");
  if (text === "") return { ok: false, problem: "it is empty" };
  const [head, ...parts] = text.split(";") as [string, ...string[]];
  // The compound's part, if any, comes first after the system, and then the view's two at most,
  // or the α mode's one.
  const compoundPart = parts[0]?.startsWith("C,") ? parts[0] : null;
  const tail = compoundPart === null ? parts : parts.slice(1);
  if (tail.length > 2) {
    return { ok: false, problem: `it has more than ${compoundPart ? "three" : "two"} ;` };
  }
  const parsedTail = parseTail(tail);
  if (!parsedTail.ok) return parsedTail;
  const tailValue = parsedTail.value;
  const after =
    !tailValue || isAlphaTail(tailValue) || isCoolTail(tailValue) ? tailValue : { view: tailValue };
  let compound: Compound | null = null;
  if (compoundPart !== null) {
    const c = parseLinkCompound(compoundPart);
    if (!c.ok) return c;
    compound = c.value;
  }

  const [first, ...rest] = head.split(",") as [string, ...string[]];
  if (first !== String(VERSION)) {
    const p = PRESETS.find((q) => q.id === first);
    if (p) {
      if (rest.length > 0) return { ok: false, problem: `the preset id ${first} takes no numbers` };
      if (compound) return { ok: false, problem: `the preset id ${first} takes no compound` };
      const system = spec(p.label, "A", "B", p.params, p.window, false);
      return { ok: true, value: { system, ...after } };
    }
    return {
      ok: false,
      problem: /^\d+$/.test(first)
        ? `version ${first} is not supported`
        : `unknown system "${first}"`,
    };
  }
  if (rest.length < 3) return { ok: false, problem: "it lacks the name and the component names" };
  const [nameText, AText, BText, ...numberTexts] = rest as [string, string, string, ...string[]];
  const count = numberTexts.length;
  const full = PARAM_KEYS.length + WINDOW_KEYS.length;
  if (count !== PARAM_KEYS.length && count !== full) {
    return { ok: false, problem: `it has ${count} numbers, not ${PARAM_KEYS.length} or ${full}` };
  }
  let names: string[];
  try {
    names = [nameText, AText, BText].map(decodeURIComponent);
  } catch {
    return { ok: false, problem: "a name is not encoded right" };
  }
  const numeric = linkValues(numberTexts.slice(0, PARAM_KEYS.length), PARAM_KEYS);
  if (!numeric.ok) return numeric;
  const params = withCompound(numeric.value, compound);
  const auto = count === PARAM_KEYS.length;
  const edges = linkValues(numberTexts.slice(PARAM_KEYS.length), WINDOW_KEYS);
  if (!edges.ok) return edges;
  const window = auto ? autoWindow(params) : edges.value;
  const [name, A, B] = names as [string, string, string];
  return { ok: true, value: { system: spec(name, A, B, params, window, auto), ...after } };
}

/** The warning for a link whose system fails in the α mode. */
const ALPHA_KEEPS = "The link's system does not apply; the α mode keeps its system.";

/** Imports the fragment's system through `panel` and sets its view, or warns about it. */
export function openLink(fragment: string, panel: SystemPanel, store: Store): void {
  const parsed = parseLink(fragment);
  if (!parsed.ok) {
    panel.warn(`Not a ThermoBRIDGE link: ${parsed.problem}.`);
    return;
  }
  const { system, view, alpha, cool } = parsed.value;
  const mode = store.state.mode;
  // The α mode keeps its system, its lock and its pad when the link's system fails: checked
  // before leaving it, as the way back re-enters the α mode afresh.
  if (mode === "alpha" && !prepareSystem(system.params, system.window, system.auto).ok) {
    panel.warn(ALPHA_KEEPS);
    panel.open(true);
    return;
  }
  // `importSystem` applies in the Δg^M mode.
  if (mode === "alpha" || alpha || view) store.setMode("dg");
  if (!panel.importSystem(system)) {
    if (store.state.mode !== mode) {
      // Going back refills the form. Outside the α mode, whose form is locked, the import then
      // fails again, so that the fields show the link's values and their issues.
      store.setMode(mode);
      if (mode !== "alpha") panel.importSystem(system);
      else panel.warn(ALPHA_KEEPS);
    }
    panel.open(true);
    return;
  }
  if (alpha) {
    store.setMode("alpha");
    store.setAlphaLock(alpha.locked);
    return;
  }
  if (cool) {
    // X₀ first: the cooling mode keeps the cut, which the new system put at the window's top only
    // if the mode was already on. An X₀ the link rounded off an invariant's or congruent point's
    // composition, where the drag pulls it, goes back onto it, so that the path has the same
    // events. A T outside the window is clamped, as the cut is. A T the link rounded off a path
    // event goes back onto it (B13), at the start of its arrest.
    const { diagram, window } = store.state;
    store.setX0(snapT(cool.X0, invariantXs(diagram.scan.events, window), linkTolerance(cool.X0)));
    store.setMode("cool");
    const events = (store.state.cool.path?.path.events ?? []).map((e) => e.T);
    store.setCut(snapT(cool.T, events, linkTolerance(cool.T)));
    return;
  }
  if (!view) return;
  // A cut outside the window is clamped, as a typed one would be; one the link rounded off a
  // marked point goes back onto it (B13). The lever rule is on exactly when the link carries X₀.
  const points = markedPointsOf(store.state.diagram.scan.events).map((e) => e.T);
  store.setCut(snapT(view.cut, points, linkTolerance(view.cut)));
  if (view.X0 !== undefined) store.setX0(view.X0);
  store.setShowLever(view.X0 !== undefined);
}

/**
 * The link to `state` on this page: its applied system, then the α mode's lock, the cooling
 * mode's point, or the Δg^M mode's cut and, with the lever rule on, X₀.
 */
export function shareUrl(state: Readonly<State>): string {
  const { mode, cut, showLever, X0, alpha } = state;
  const tail =
    mode === "alpha"
      ? { alpha: { locked: alpha.lock } }
      : mode === "cool"
        ? { cool: { T: cut, X0 } }
        : showLever
          ? { cut, X0 }
          : { cut };
  return location.href.replace(/#.*$/, "") + toLink(appliedSystem(state), tail);
}
