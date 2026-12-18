// The microstructure's key (plan §9 phase 24): each ledger phase's tint, and a line per
// constituent naming it with its share of the whole. No DOM here.

import { type ConstituentAt, type Ledger } from "../../physics/constituents";
import { mixtureNames, type NameRules } from "../../physics/fields";
import { COMPOUND, LIQUID } from "../../physics/gibbs";
import { pct } from "../format";
import { TINY } from "./geometry";
import type { Swap } from "./layout";

/** The colour of a ledger phase: the solid's two shades, the liquid's two, the compound. */
export type Tint = "alpha" | "beta" | "l1" | "l2" | "compound";

/** Each tint's custom property (styles/tokens.css). */
export const TINTS: Record<Tint, string> = {
  alpha: "--micro-alpha",
  beta: "--micro-beta",
  l1: "--micro-l1",
  l2: "--micro-l2",
  compound: "--micro-compound",
};

/** The tint of a phase named `name`: β and the second of a pair (α₂, L₂) the darker shade. */
function tintOf(phase: string, name: string): Tint {
  if (phase === COMPOUND) return "compound";
  const second = name === "β" || name.endsWith("₂");
  if (phase === LIQUID) return second ? "l2" : "l1";
  return second ? "beta" : "alpha";
}

/** The mixture of a ledger row: its phases present, with their X. */
function presentAt(l: Ledger, row: Ledger["rows"][number]) {
  const held = new Map<number, number>();
  l.slots.forEach((s, k) => held.set(s.phase, (held.get(s.phase) ?? 0) + (row.amounts[k] ?? 0)));
  return l.phases.filter((p) => row.X[p.id] !== null && (held.get(p.id) ?? 0) > 0);
}

const tintCache = new WeakMap<Ledger, Map<number, Tint>>();

/**
 * Each ledger phase's tint, kept for the whole path (L₂ droplets stay the darker teal when L₁ has
 * gone): from its name where it first shares the mixture with another phase of its PhaseId (L₁ or
 * L₂, not the "L" it was alone, which would give the matrix of a gap entered right of X_c L₁'s
 * shade, the same as its L₁ droplets), else from its name where it first appears.
 */
export function tintsOf(l: Ledger, rules: NameRules): Map<number, Tint> {
  let tints = tintCache.get(l);
  if (tints) return tints;
  tints = new Map();
  for (const paired of [true, false]) {
    for (const row of l.rows) {
      const present = presentAt(l, row);
      const names = mixtureNames(
        rules,
        present.map((p) => ({ phase: p.phase, X: row.X[p.id]! })),
      );
      present.forEach((p, k) => {
        if (tints!.has(p.id)) return;
        if (paired && !present.some((q) => q !== p && q.phase === p.phase)) return;
        tints!.set(p.id, tintOf(p.phase, names[k]!));
      });
    }
  }
  tintCache.set(l, tints);
  return tints;
}

/** A line of the key: a constituent's name, its phases' tints and its share of the whole. */
export interface KeyItem {
  text: string;
  tints: Tint[];
  /** Its share, 0–1. */
  share: number;
  /** Its share in whole percent, the key's adding up to 100. */
  percent: number;
}

/** "liquid" for L, else the liquid's name. */
const liquidWord = (name: string) => (name === "L" ? "liquid" : name);

/**
 * A constituent's name in the key, from its kind and its phases' names, or as the swap drew it:
 * what is scattered filling its host's ring as a liquid or a matrix, the host scattered over it as
 * droplets or particles.
 */
function keyText(c: ConstituentAt, names: Map<number, string>, swap?: Swap): string {
  const ps = [...c.phases].sort((a, b) => b.f - a.f);
  const name = names.get(ps[0]!.id) ?? "?";
  const all = ps.map((p) => names.get(p.id) ?? "?");
  const liquid = ps[0]!.phase === LIQUID;
  if (swap === "fills") return liquid ? liquidWord(name) : `${name} matrix`;
  if (swap === "strewn") {
    if (liquid) return `${name} droplets`;
    if (c.constituent.kind !== "colony") return `${name} particles`;
  }
  switch (c.constituent.kind) {
    case "liquid":
      return liquidWord(name);
    case "primary":
      return `primary ${name}`;
    case "droplets":
      return `${name} droplets`;
    case "pockets":
      return `${liquidWord(name)} pockets`;
    case "precipitates":
      return `${name} precipitates`;
    case "shell":
      return `${name} shell`;
    case "rim":
      return `${name} rim`;
    case "colony": {
      const sorted = [...c.phases].sort((a, b) => a.X - b.X).map((p) => names.get(p.id));
      const text = `${c.constituent.event ?? "lamellar"} (${sorted.join(" + ")})`;
      return swap === "strewn" ? `${text} islands` : text;
    }
  }
  return all.join(" + ");
}

/** Whole percentages of `shares` (which add to 1) that add up to 100, by largest remainder. */
export function percentsOf(shares: readonly number[]): number[] {
  const raw = shares.map((s) => 100 * s);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, x) => a + x, 0);
  const order = raw.map((r, k) => ({ k, rem: r - Math.floor(r) })).sort((a, b) => b.rem - a.rem);
  for (const { k } of order) {
    if (left <= 0) break;
    out[k]!++;
    left--;
  }
  return out;
}

/**
 * The key for the constituents `at`: one line per name, in the order they formed, so that
 * precipitates in several hosts read as one. `swapped` (the layout's) names those the swap drew
 * the other way round as drawn.
 */
export function keyOf(
  l: Ledger,
  at: readonly ConstituentAt[],
  rules: NameRules,
  swapped?: ReadonlyMap<number, Swap>,
): KeyItem[] {
  const present = new Map<number, number>();
  for (const c of at) for (const p of c.phases) present.set(p.id, p.X);
  const ids = [...present.keys()].sort((a, b) => a - b);
  const names = mixtureNames(
    rules,
    ids.map((id) => ({ phase: l.phases[id]!.phase, X: present.get(id)! })),
  );
  const nameOf = new Map(ids.map((id, k) => [id, names[k]!]));
  const tints = tintsOf(l, rules);
  const items = new Map<string, Omit<KeyItem, "percent">>();
  const sorted = [...at]
    .filter((c) => c.total > TINY)
    .sort(
      (a, b) =>
        b.constituent.formedAt - a.constituent.formedAt || a.constituent.id - b.constituent.id,
    );
  for (const c of sorted) {
    const text = keyText(c, nameOf, swapped?.get(c.constituent.id));
    const item = items.get(text);
    if (item) item.share += c.total;
    else {
      const phases =
        c.constituent.kind === "colony"
          ? [...c.phases].sort((a, b) => a.X - b.X)
          : [...c.phases].sort((a, b) => b.f - a.f);
      items.set(text, {
        text,
        tints: phases.map((p) => tints.get(p.id) ?? "alpha"),
        share: c.total,
      });
    }
  }
  const list = [...items.values()];
  const sum = list.reduce((a, i) => a + i.share, 0) || 1;
  const percents = percentsOf(list.map((i) => i.share / sum));
  return list.map((i, k) => ({ ...i, percent: percents[k]! }));
}

/** A key line as text: "primary α 42 %", or "< 1 %" for a trace. */
export const keyLine = (item: KeyItem) =>
  `${item.text} ${item.percent === 0 ? `<\u00a01\u00a0%` : pct(item.percent)}`;
