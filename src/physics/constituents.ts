// The microstructure's bookkeeping (plan §9 phase 22, §10.4 items 12–13): a ledger of
// constituents, each with a kind and its phases' amounts, built once per cooling path by walking
// it from the top. At every point of the path each phase's total over the constituents equals its
// lever fraction; the rules below decide only where it sits (A9).
//
// On a leg the amounts change continuously. A shrinking phase is taken from the constituents that
// hold it in proportion to the amount each holds (§10.4 item 13): each region keeps its own overall
// composition, which diffusion evens out within a grain or a colony but not across the sample,
// and applies the lever rule locally. The growing phase goes
// - from the liquid into a solid: to that solid's primary grains (else its latest shell or rim,
//   else new primary grains);
// - from a solid into the liquid: to pockets on the grain boundaries;
// - from one liquid into the other: to the liquid that holds it, else droplets;
// - from one solid into another: precipitates inside each constituent the partner was taken
//   from, or into that constituent itself when it already holds the growing phase (a colony).
// At a path event the amounts jump, the extent from the mixtures above and below, and its kind
// decides where the products go (the table in plan §9 phase 22).

import { LIQUID, type PhaseId } from "./gibbs";
import type { TieEnd } from "./hull";
import type { PhaseShare } from "./lever";
import type { CoolingPath, PathEvent, PathEventKind, PathPoint } from "./path";

const KINDS = [
  "liquid",
  "primary",
  "droplets",
  "pockets",
  "precipitates",
  "shell",
  "rim",
  "colony",
] as const;
export type ConstituentKind = (typeof KINDS)[number];

/** A phase of the path, such as α or β: two phases of one PhaseId (a gap) are two. */
export interface LedgerPhase {
  id: number;
  phase: PhaseId;
}

export interface Constituent {
  id: number;
  kind: ConstituentKind;
  /** The T at which it formed, K. */
  formedAt: number;
  /** The path event it formed at; null on a leg (or at the window's top). */
  event: PathEventKind | null;
  /** The constituent it sits in or on (a precipitate's grain, a shell's core); else null. */
  host: number | null;
}

/** One phase's amount in one constituent. */
export interface Slot {
  constituent: number;
  phase: number;
}

/** The ledger at one point of the path. */
export interface LedgerRow {
  T: number;
  /** Each ledger phase's composition, null where it is absent. */
  X: (number | null)[];
  /** Each slot's amount, a mole fraction of the whole. */
  amounts: number[];
}

export interface Ledger {
  phases: LedgerPhase[];
  constituents: Constituent[];
  slots: Slot[];
  /** One per point of the path's legs, T decreasing: each path event's T twice, above first. */
  rows: LedgerRow[];
}

/**
 * Changes of a phase's amount below this are rounding, which `settle` absorbs: otherwise the two
 * equal halves of a symmetric gap would trade 10⁻¹⁷ back and forth, each time as new precipitates.
 */
const NOISE = 1e-12;

/** A phase of a mixture with the id of its ledger phase. */
export type LedgerShare = PhaseShare & { id: number };

/** An amount taken from a constituent. */
interface Take {
  constituent: number;
  phase: number;
  amount: number;
}

/** Builds the ledger point by point. */
class Builder {
  phases: LedgerPhase[] = [];
  constituents: Constituent[] = [];
  slots: Slot[] = [];
  #slotOf = new Map<string, number>();
  amounts: number[] = [];
  rows: LedgerRow[] = [];
  current: LedgerShare[] = [];

  phaseOf(id: number): PhaseId {
    return this.phases[id]!.phase;
  }

  isLiquid(id: number): boolean {
    return this.phaseOf(id) === LIQUID;
  }

  slot(c: number, p: number): number {
    const key = `${c}:${p}`;
    let s = this.#slotOf.get(key);
    if (s === undefined) {
      s = this.slots.length;
      this.slots.push({ constituent: c, phase: p });
      this.amounts.push(0);
      this.#slotOf.set(key, s);
    }
    return s;
  }

  holds(c: number, p: number): boolean {
    return this.#slotOf.has(`${c}:${p}`);
  }

  add(c: number, p: number, amount: number): void {
    this.amounts[this.slot(c, p)]! += amount;
  }

  make(kind: ConstituentKind, T: number, event: PathEventKind | null, host: number | null) {
    const c: Constituent = { id: this.constituents.length, kind, formedAt: T, event, host };
    this.constituents.push(c);
    return c.id;
  }

  /** The latest constituent of one of `kinds` that holds p (a slot, even if empty), else null. */
  latest(p: number, kinds: readonly ConstituentKind[], host?: number): number | null {
    for (let c = this.constituents.length - 1; c >= 0; c--) {
      const k = this.constituents[c]!;
      if (!kinds.includes(k.kind) || !this.holds(c, p)) continue;
      if (host !== undefined && k.host !== host) continue;
      return c;
    }
    return null;
  }

  /** Takes `amount` of p from its holders, from each in proportion to what it holds (§10.4 item 13). */
  take(p: number, amount: number): Take[] {
    const holders = this.slots
      .map((s, k) => ({ s, k }))
      .filter(({ s, k }) => s.phase === p && this.amounts[k]! > 0);
    const held = holders.reduce((a, { k }) => a + this.amounts[k]!, 0);
    if (!(held > 0)) return [];
    const share = Math.min(1, amount / held);
    return holders.map(({ s, k }) => {
      const a = this.amounts[k]! * share;
      this.amounts[k]! -= a;
      return { constituent: s.constituent, phase: p, amount: a };
    });
  }

  /** Where a solid grows out of the liquid: its primary grains, else its latest shell or rim. */
  growth(p: number, T: number, event: PathEventKind | null): number {
    return (
      this.latest(p, ["primary"]) ??
      this.latest(p, ["shell", "rim"]) ??
      this.make("primary", T, event, null)
    );
  }

  /** Where a liquid grows out of the other liquid: the liquid that holds it, else droplets. */
  liquidHome(p: number, T: number, event: PathEventKind | null, host: number | null): number {
    return (
      this.latest(p, ["liquid"]) ??
      this.latest(p, ["droplets"]) ??
      this.make("droplets", T, event, host)
    );
  }

  /** Where a liquid grows out of a solid: pockets on the grain boundaries. */
  pockets(p: number, T: number, event: PathEventKind | null, host: number | null): number {
    return this.latest(p, ["pockets"]) ?? this.make("pockets", T, event, host);
  }

  /** The leg's rules: `amount` of p grows out of what `takes` took. */
  place(p: number, amount: number, takes: Take[], T: number, event: PathEventKind | null) {
    const taken = takes.reduce((s, t) => s + t.amount, 0);
    const main = takes.reduce<Take | null>((m, t) => (m && m.amount >= t.amount ? m : t), null);
    if (!main) {
      // Rounding with nothing taken: to any constituent that holds p, else a new one.
      const c =
        this.latest(p, KINDS) ??
        (this.isLiquid(p) ? this.liquidHome(p, T, event, null) : this.growth(p, T, event));
      this.add(c, p, amount);
      return;
    }
    const fromLiquid = this.isLiquid(main.phase);
    if (this.isLiquid(p)) {
      const c = fromLiquid
        ? this.liquidHome(p, T, event, main.constituent)
        : this.pockets(p, T, event, main.constituent);
      this.add(c, p, amount);
    } else if (fromLiquid) {
      this.add(this.growth(p, T, event), p, amount);
    } else {
      // Precipitates in each constituent the partner was taken from, in proportion; a share
      // below rounding goes with the largest, rather than start precipitates of its own.
      const shares = takes.map((t) =>
        taken > 0 ? (amount * t.amount) / taken : amount / takes.length,
      );
      const trace = shares.reduce((a, x) => (x > NOISE ? a : a + x), 0);
      for (const [k, t] of takes.entries()) {
        if (!(shares[k]! > NOISE)) continue;
        const share = shares[k]! + (t === main ? trace : 0);
        const host = t.constituent;
        const c = this.holds(host, p)
          ? host
          : (this.latest(p, ["precipitates"], host) ?? this.make("precipitates", T, event, host));
        this.add(c, p, share);
      }
    }
  }

  /** The current mixture's phases mapped onto ledger phases, new ones made for the rest. */
  assign(point: PathPoint, anchors: readonly TieEnd[] | null): LedgerShare[] {
    const prev = this.current;
    // At an invariant each phase is one of its three points; elsewhere the nearest in X.
    const anchor = (phase: PhaseId, X: number) => {
      let best = -1;
      anchors?.forEach((a, k) => {
        if (a.phase !== phase) return;
        if (best < 0 || Math.abs(a.X - X) < Math.abs(anchors[best]!.X - X)) best = k;
      });
      return best;
    };
    const pairs: { i: number; j: number; d: number }[] = [];
    point.phases.forEach((q, j) => {
      prev.forEach((p, i) => {
        if (p.phase !== q.phase) return;
        const d = anchors
          ? anchor(p.phase, p.X) === anchor(q.phase, q.X)
            ? 0
            : Infinity
          : Math.abs(p.X - q.X);
        if (d < Infinity) pairs.push({ i, j, d });
      });
    });
    pairs.sort((a, b) => a.d - b.d || a.j - b.j);
    const ids: (number | null)[] = point.phases.map(() => null);
    const used = new Set<number>();
    for (const { i, j } of pairs) {
      if (used.has(i) || ids[j] !== null) continue;
      used.add(i);
      ids[j] = prev[i]!.id;
    }
    return point.phases.map((q, j) => {
      let id = ids[j];
      if (id === null || id === undefined) {
        id = this.phases.length;
        this.phases.push({ id, phase: q.phase });
      }
      return { id, phase: q.phase, X: q.X, f: q.f };
    });
  }

  /** Each ledger phase's change from the current mixture to `next`. */
  changes(next: LedgerShare[]): { p: number; d: number }[] {
    const d = new Map<number, number>();
    for (const c of this.current) d.set(c.id, -c.f);
    for (const c of next) d.set(c.id, (d.get(c.id) ?? 0) + c.f);
    return [...d].map(([p, v]) => ({ p, d: v })).filter((c) => Math.abs(c.d) > NOISE);
  }

  /** Puts each phase's total back on its lever fraction, against rounding. */
  settle(): void {
    const totals = new Map<number, number>();
    this.slots.forEach((s, k) =>
      totals.set(s.phase, (totals.get(s.phase) ?? 0) + this.amounts[k]!),
    );
    const present = new Set(this.current.map((c) => c.id));
    for (const c of this.current) {
      const diff = c.f - (totals.get(c.id) ?? 0);
      if (diff === 0) continue;
      let best = -1;
      this.slots.forEach((s, k) => {
        if (s.phase === c.id && (best < 0 || this.amounts[k]! > this.amounts[best]!)) best = k;
      });
      if (best >= 0) this.amounts[best] = Math.max(0, this.amounts[best]! + diff);
    }
    // A phase that has gone holds nothing.
    this.slots.forEach((s, k) => {
      if (!present.has(s.phase)) this.amounts[k] = 0;
    });
  }

  row(T: number): void {
    const X: (number | null)[] = this.phases.map(() => null);
    for (const c of this.current) X[c.id] = c.X;
    this.rows.push({ T, X, amounts: [...this.amounts] });
  }

  /** The first mixture, at the window's top (A5): liquid, primary grains, droplets, precipitates. */
  start(point: PathPoint): void {
    this.current = this.assign(point, null);
    const byF = [...this.current].sort((a, b) => b.f - a.f);
    const liquid = byF.find((c) => c.phase === LIQUID);
    const solid = byF.find((c) => c.phase !== LIQUID);
    let matrix: number | null = null;
    let grains: number | null = null;
    for (const c of byF) {
      let k: number;
      if (c === liquid) k = matrix = this.make("liquid", point.T, null, null);
      else if (c.phase === LIQUID) k = this.make("droplets", point.T, null, matrix);
      else if (c === solid || liquid !== undefined)
        k = grains = this.make("primary", point.T, null, null);
      else k = this.make("precipitates", point.T, null, grains);
      this.add(k, c.id, c.f);
    }
    this.row(point.T);
  }

  /** A step along a leg, or a path event that follows the leg's rules. */
  legStep(point: PathPoint, event: PathEventKind | null): void {
    const next = this.assign(point, null);
    const ch = this.changes(next);
    const takes = ch.filter((c) => c.d < 0).flatMap((c) => this.take(c.p, -c.d));
    for (const c of ch) if (c.d > 0) this.place(c.p, c.d, takes, point.T, event);
    this.current = next;
    this.settle();
    this.row(point.T);
  }

  /** A path event: its kind decides where the products go. */
  reaction(e: PathEvent): void {
    const { kind, T } = e;
    const anchors = e.event && e.event.points.length === 3 ? e.event.points : null;
    const next = this.assign(e.below, anchors);
    const ch = this.changes(next);
    const consumed = ch.filter((c) => c.d < 0);
    const produced = ch.filter((c) => c.d > 0);
    const takes = consumed.flatMap((c) => this.take(c.p, -c.d));
    const largest = (ts: Take[]) =>
      ts.reduce<Take | null>((m, t) => (m && m.amount >= t.amount ? m : t), null)?.constituent ??
      null;
    const total = takes.reduce((s, t) => s + t.amount, 0);
    const solidTakes = takes.filter((t) => !this.isLiquid(t.phase));

    const rule = total > 0 ? kind : null;
    switch (rule) {
      case "eutectic": {
        // The liquid left becomes one colony of the products.
        const colony = this.make("colony", T, kind, largest(takes));
        for (const c of produced) this.add(colony, c.p, c.d);
        break;
      }
      case "eutectoid":
      case "monotectoid": {
        // Each constituent that held the parent becomes a colony in place.
        const byHost = new Map<number, number>();
        for (const t of takes)
          byHost.set(t.constituent, (byHost.get(t.constituent) ?? 0) + t.amount);
        for (const [host, a] of byHost) {
          const colony = this.make("colony", T, kind, host);
          for (const c of produced) this.add(colony, c.p, (c.d * a) / total);
        }
        break;
      }
      case "congruent": {
        // Every grain changes phase in place.
        for (const c of produced) {
          for (const t of takes) this.add(t.constituent, c.p, (c.d * t.amount) / total);
        }
        break;
      }
      case "peritectic": {
        // A shell on the solid it consumes; anything else by the leg's rules.
        const shell = this.make("shell", T, kind, largest(solidTakes));
        for (const c of produced) {
          if (this.isLiquid(c.p)) this.place(c.p, c.d, takes, T, kind);
          else this.add(shell, c.p, c.d);
        }
        break;
      }
      case "peritectoid": {
        // Rims on the minority phase of the two consumed, by their fractions above.
        const above = (p: number) => this.current.find((c) => c.id === p)?.f ?? 0;
        const minority = consumed.reduce((m, c) => (above(c.p) < above(m.p) ? c : m));
        const rim = this.make("rim", T, kind, largest(takes.filter((t) => t.phase === minority.p)));
        for (const c of produced) this.add(rim, c.p, c.d);
        break;
      }
      case "syntectic": {
        // Rims on the droplets; the liquid in excess remains.
        const droplets = takes.filter((t) => this.constituents[t.constituent]!.kind === "droplets");
        const rim = this.make("rim", T, kind, largest(droplets.length > 0 ? droplets : takes));
        for (const c of produced) {
          if (this.isLiquid(c.p)) this.place(c.p, c.d, takes, T, kind);
          else this.add(rim, c.p, c.d);
        }
        break;
      }
      case "metatectic": {
        // New grains inside the grains it consumes, the liquid in pockets on their boundaries.
        const host = largest(takes);
        for (const c of produced) {
          const k = this.isLiquid(c.p)
            ? this.pockets(c.p, T, kind, host)
            : this.make("primary", T, kind, host);
          this.add(k, c.p, c.d);
        }
        break;
      }
      case "monotectic": {
        // The solid to its grains, the new liquid to the liquid left. Where the reaction used up
        // the matrix liquid, the droplets of the liquid left merge with the new into the matrix's
        // place, so that the solid grows as grains in it rather than the droplets sit on the solid.
        const matrix = takes.find((t) => this.constituents[t.constituent]!.kind === "liquid");
        const spent =
          matrix !== undefined &&
          this.slots.every(
            (s, k) => s.constituent !== matrix.constituent || this.amounts[k]! <= NOISE,
          );
        for (const c of produced) {
          if (!this.isLiquid(c.p)) {
            this.add(this.growth(c.p, T, kind), c.p, c.d);
            continue;
          }
          if (!spent) {
            this.add(this.liquidHome(c.p, T, kind, largest(takes)), c.p, c.d);
            continue;
          }
          this.slots.forEach((s, k) => {
            const host = this.constituents[s.constituent]!;
            if (s.phase !== c.p || host.kind !== "droplets" || host.host !== matrix.constituent)
              return;
            this.add(matrix.constituent, c.p, this.amounts[k]!);
            this.amounts[k] = 0;
          });
          this.add(matrix.constituent, c.p, c.d);
        }
        break;
      }
      case "liquidus":
      case "solidus":
      case "solvus":
      case "binodal":
      case "critical":
      case "melting":
      case "minimum":
      case "maximum":
      case null:
        // Boundaries, critical points, and the liquid freezing at once at a melting point, a
        // congruent minimum or maximum: the leg's rules.
        for (const c of produced) this.place(c.p, c.d, takes, T, kind);
        break;
      default: {
        const unknown: never = rule;
        throw new Error(`no ledger rule for ${String(unknown)}`);
      }
    }
    this.current = next;
    this.settle();
    this.row(T);
  }
}

/** The ledger of a cooling path. */
export function ledger(path: CoolingPath): Ledger {
  const b = new Builder();
  path.legs.forEach((leg, k) => {
    leg.points.forEach((point, i) => {
      if (k === 0 && i === 0) b.start(point);
      else if (i === 0) b.reaction(path.events[k - 1]!);
      else b.legStep(point, null);
    });
  });
  return { phases: b.phases, constituents: b.constituents, slots: b.slots, rows: b.rows };
}

/** A constituent at one T, with each of its phases there and its share of the whole. */
export interface ConstituentAt {
  constituent: Constituent;
  phases: LedgerShare[];
  /** Its share of the whole. */
  total: number;
}

/**
 * The constituents at T, those with anything in them: from the row at or above T, amounts and
 * compositions linear to the next row below. At a path event's T, the mixture just below, with
 * the reaction complete; above the top the first row, below the bottom the last.
 */
export function constituentsAt(l: Ledger, T: number): ConstituentAt[] {
  const { rows } = l;
  let k = 0;
  while (k + 1 < rows.length && rows[k + 1]!.T >= T) k++;
  const a = rows[k]!;
  const b = rows[k + 1];
  const w = b && a.T > b.T && T < a.T ? (a.T - Math.max(T, b.T)) / (a.T - b.T) : 0;
  const lerp = (x: number, y: number) => x + w * (y - x);
  const out = new Map<number, ConstituentAt>();
  l.slots.forEach((s, j) => {
    const amount = lerp(a.amounts[j] ?? 0, b?.amounts[j] ?? a.amounts[j] ?? 0);
    if (!(amount > 0)) return;
    const Xa = a.X[s.phase] ?? null;
    const Xb = b?.X[s.phase] ?? null;
    const X = Xa === null ? Xb! : Xb === null ? Xa : lerp(Xa, Xb);
    let c = out.get(s.constituent);
    if (!c) {
      c = { constituent: l.constituents[s.constituent]!, phases: [], total: 0 };
      out.set(s.constituent, c);
    }
    c.phases.push({ id: s.phase, phase: l.phases[s.phase]!.phase, X, f: amount });
    c.total += amount;
  });
  return [...out.values()];
}
