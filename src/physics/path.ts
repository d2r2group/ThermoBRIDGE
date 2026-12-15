// The cooling path of plan §9 phase 22: one overall composition X₀ followed down the window in
// equilibrium. At each of the scan's steps the field that holds X₀ comes from `lever` on the
// step's stored hull, never a new hull. Where the field changes, a *path event*: an isothermal
// reaction or a critical point from the scan's events, or a boundary of a field, whose T comes
// from intersecting X₀ with the diagram's boundaries and then solving the tie line's end onto X₀.
// Between two path events the field is fixed: a *leg*.

import {
  INVARIANT_KINDS,
  type DiagramEvent,
  type EventKind,
  type Scan,
  type TieAt,
} from "./events";
import type { NameRules } from "./fields";
import { LIQUID, phaseAt, type Params, type PhaseId } from "./gibbs";
import { refineTie, type Field, type TieEnd } from "./hull";
import { lever } from "./lever";
import type { Boundary } from "./boundaries";

/** A phase of the mixture at one T: its composition and its mole fraction. */
export interface PathPhase {
  phase: PhaseId;
  X: number;
  f: number;
}

/** The mixture at one T: one phase, or the two ends of a tie line, X increasing. */
export interface PathPoint {
  T: number;
  phases: PathPhase[];
}

/** A boundary crossed by X₀, named from the fields on each side. */
export type BoundaryKind = "liquidus" | "solidus" | "solvus" | "binodal";

export type PathEventKind = EventKind | BoundaryKind;

/** Where the field that holds X₀ changes. */
export interface PathEvent {
  kind: PathEventKind;
  T: number;
  /** The mixture just above and just below, both at T. */
  above: PathPoint;
  below: PathPoint;
  /** The scan's event: an isothermal reaction or a critical point; null at a boundary. */
  event: DiagramEvent | null;
}

/** One field's stretch of the path: its mixture at each step, T decreasing, ends included. */
export interface Leg {
  points: PathPoint[];
}

/**
 * The cooling path: `legs[k]` runs from `events[k − 1]` (or the window's top) down to
 * `events[k]` (or the window's bottom), so there is one more leg than there are events.
 */
export interface CoolingPath {
  X0: number;
  Ttop: number;
  Tbottom: number;
  legs: Leg[];
  events: PathEvent[];
}

/** What the path needs of the diagram: its scan and its boundaries. */
export interface PathDiagram {
  scan: Scan;
  boundaries: readonly Boundary[];
}

/** A path whose fields do not join up (a bug, not physics). */
export class PathError extends Error {}

/** X₀ lies this close to a point's X to sit on it (a congruent, critical or melting point). */
export const ON_POINT = 1e-9;
/** A boundary crossed this close to a scan event is that event, K. */
const SAME_T = 1e-6;
/** Steps this close to a leg's ends belong to the end's own solve, K. */
const EDGE = 1e-6;
/** The boundary solve stops when the tie line's end lies this close to X₀. */
const X_TOL = 1e-14;

/** `lever` names the phases, which the path does not need. */
const NAMING: NameRules = { solid: "S", compound: null };

/** The mixture on `fields` at X₀. */
function mixture(T: number, X0: number, fields: readonly Field[]): PathPoint {
  const l = lever(X0, fields, NAMING);
  if (l.kind === "invariant") throw new PathError("an invariant among a hull's fields");
  return { T, phases: l.phases.map((p) => ({ phase: p.phase, X: p.X, f: p.fraction! })) };
}

/** The fields of a scan event's side, from its tie lines and the signature (hull.ts). */
function fieldsOfTies(ties: readonly TieAt[], sig: string): Field[] {
  const fields: Field[] = [];
  let X = 0;
  let phase: PhaseId = sig.split(" ")[0]!;
  for (const [a, b] of ties) {
    fields.push({ kind: "single", phase, X: [X, a.X] });
    fields.push({ kind: "tie", ends: [a, b], slope: 0, intercept: 0 });
    X = b.X;
    phase = b.phase;
  }
  fields.push({ kind: "single", phase, X: [X, 1] });
  return fields;
}

/** One phase at X₀. */
const single = (T: number, phase: PhaseId, X0: number): PathPoint => ({
  T,
  phases: [{ phase, X: X0, f: 1 }],
});

/** The key of a mixture's field: its phases, left to right. */
export const fieldKey = (p: PathPoint) => p.phases.map((q) => q.phase).join("|");

/** Whether X₀ takes part in the scan's event, and so the path has it as an event. */
function onPath(e: DiagramEvent, X0: number): boolean {
  if (INVARIANT_KINDS.includes(e.kind)) {
    return e.points[0]!.X < X0 && X0 < e.points[2]!.X;
  }
  return Math.abs(X0 - e.points[0]!.X) <= ON_POINT;
}

/** The mixtures just above and below a scan event that X₀ takes part in. */
function eventSides(e: DiagramEvent, X0: number): { above: PathPoint; below: PathPoint } {
  if (INVARIANT_KINDS.includes(e.kind)) {
    return {
      above: mixture(e.T, X0, fieldsOfTies(e.above, e.sigAbove)),
      below: mixture(e.T, X0, fieldsOfTies(e.below, e.sigBelow)),
    };
  }
  // X₀ on the point itself. At a critical point the gap opens below it about X₀, a half of each.
  if (e.kind === "critical") {
    const phase = e.points[0]!.phase;
    return {
      above: single(e.T, phase, X0),
      below: {
        T: e.T,
        phases: [
          { phase, X: X0, f: 0.5 },
          { phase, X: X0, f: 0.5 },
        ],
      },
    };
  }
  if (e.kind === "congruent") {
    // points: the outer phase, then the middle one, whose field opens on the side with the
    // zero-width tie lines.
    const [outer, middle] = [e.points[0]!.phase, e.points[1]!.phase];
    const X = e.points[0]!.X;
    const middleBelow = e.below.some(([p, q]) => p.X === X && q.X === X);
    return middleBelow
      ? { above: single(e.T, outer, X0), below: single(e.T, middle, X0) }
      : { above: single(e.T, middle, X0), below: single(e.T, outer, X0) };
  }
  // A melting point, a congruent minimum or maximum: the liquid above, the solid below.
  const solid = e.points.find((p) => p.phase !== LIQUID)!.phase;
  return { above: single(e.T, LIQUID, X0), below: single(e.T, solid, X0) };
}

/** The name of a boundary between a one-phase field and a tie line. */
function boundaryKind(one: PhaseId, tie: [PhaseId, PhaseId]): BoundaryKind {
  const liquids = tie.filter((p) => p === LIQUID).length;
  if (one === LIQUID) return liquids === 2 ? "binodal" : "liquidus";
  return liquids > 0 ? "solidus" : "solvus";
}

/** A boundary crossing: its T, solved, and the tie line there. */
interface Crossing {
  T: number;
  ends: [TieEnd, TieEnd];
}

/**
 * The T in segment i of the boundary `own` (side `side` of the tie line between `left` and
 * `right`) at which the tie line's end lies on X₀: regula falsi (Illinois) on the end's X, each
 * tie line refined at its T from the polylines' guesses.
 */
function solveCrossing(
  params: Params,
  left: Boundary,
  right: Boundary,
  side: 0 | 1,
  i: number,
  X0: number,
): Crossing {
  const own = side === 0 ? left : right;
  const [p, q] = own.phases;
  const T0 = own.points[i]!.T;
  const T1 = own.points[i + 1]!.T;
  const lerp = (pts: Boundary["points"], T: number) =>
    pts[i]!.X + ((T - T0) / (T1 - T0)) * (pts[i + 1]!.X - pts[i]!.X);
  const guess = (T: number): [TieEnd, TieEnd] => [
    { phase: p, X: lerp(left.points, T) },
    { phase: q, X: lerp(right.points, T) },
  ];
  let [ta, tb] = [T0, T1];
  let fa = own.points[i]!.X - X0;
  let fb = own.points[i + 1]!.X - X0;
  if (fb === 0)
    return {
      T: tb,
      ends: [left.points[i + 1]!, right.points[i + 1]!].map((e, k) => ({
        phase: [p, q][k]!,
        X: e.X,
      })) as [TieEnd, TieEnd],
    };
  // The linear intersection, should no refinement converge.
  const linear = tb - (fb * (tb - ta)) / (fb - fa);
  let best: Crossing = { T: linear, ends: guess(linear) };
  let moved: "a" | "b" | null = null;
  for (let iter = 0; iter < 60; iter++) {
    const T = Math.min(
      tb,
      Math.max(ta, fb === fa ? 0.5 * (ta + tb) : tb - (fb * (tb - ta)) / (fb - fa)),
    );
    const g = guess(T);
    const r = refineTie(phaseAt(params, p, T), phaseAt(params, q, T), g[0].X, g[1].X);
    if (!r) break;
    best = { T, ends: r.ends };
    const f = r.ends[side].X - X0;
    if (Math.abs(f) <= X_TOL || tb - ta <= 1e-12 * T) break;
    if (f < 0 === fa < 0) {
      ta = T;
      fa = f;
      if (moved === "a") fb /= 2;
      moved = "a";
    } else {
      tb = T;
      fb = f;
      if (moved === "b") fa /= 2;
      moved = "b";
    }
  }
  return best;
}

/** The boundary events of X₀: where it crosses a boundary of the diagram, T decreasing. */
function boundaryEvents(params: Params, boundaries: readonly Boundary[], X0: number): PathEvent[] {
  const out: PathEvent[] = [];
  // `boundaries` lists each tie line's left end, then its right (boundaries.ts).
  for (let k = 0; k + 1 < boundaries.length; k += 2) {
    const left = boundaries[k]!;
    const right = boundaries[k + 1]!;
    if (left.side !== 0 || right.side !== 1 || left.points.length !== right.points.length) {
      throw new PathError("boundaries do not come in pairs");
    }
    for (const side of [0, 1] as const) {
      const own = side === 0 ? left : right;
      const pts = own.points;
      for (let i = 0; i + 1 < pts.length; i++) {
        const da = pts[i]!.X - X0;
        const db = pts[i + 1]!.X - X0;
        if (da < 0 === db < 0 || !(pts[i + 1]!.T > pts[i]!.T)) continue;
        const { T, ends } = solveCrossing(params, left, right, side, i, X0);
        // X₀ lies inside the tie line below the crossing when the end is on the far side of it.
        const insideBelow = side === 0 ? da < 0 : !(da < 0);
        const [a, b] = ends;
        const span = b.X - a.X;
        const fb = span > 0 ? Math.min(1, Math.max(0, (X0 - a.X) / span)) : 0;
        const tie: PathPoint = {
          T,
          phases: [
            { phase: a.phase, X: a.X, f: 1 - fb },
            { phase: b.phase, X: b.X, f: fb },
          ],
        };
        const one = single(T, own.phases[side], X0);
        out.push({
          kind: boundaryKind(own.phases[side], own.phases),
          T,
          above: insideBelow ? one : tie,
          below: insideBelow ? tie : one,
          event: null,
        });
      }
    }
  }
  return out;
}

/**
 * The cooling path of X₀ (clamped into [0, 1]) through the diagram of `params`, from the top of
 * its scan's window to the bottom.
 */
export function coolingPath(params: Params, diagram: PathDiagram, X0: number): CoolingPath {
  const X = Math.min(1, Math.max(0, X0));
  const { steps, events, window } = diagram.scan;

  const reactions: PathEvent[] = events
    .filter((e) => onPath(e, X))
    .map((e) => ({ kind: e.kind, T: e.T, ...eventSides(e, X), event: e }));
  const crossings = boundaryEvents(params, diagram.boundaries, X).filter(
    (b) => !reactions.some((e) => Math.abs(e.T - b.T) < SAME_T),
  );
  const pathEvents = [...reactions, ...crossings].sort((a, b) => b.T - a.T);

  const atStep = (k: number) => {
    const s = steps[k]!;
    return mixture(s.T, X, s.hull.fields);
  };
  const legs: Leg[] = [];
  let next = steps.length - 1;
  for (let k = 0; k <= pathEvents.length; k++) {
    const top = k === 0 ? atStep(steps.length - 1) : pathEvents[k - 1]!.below;
    const bottom = k === pathEvents.length ? atStep(0) : pathEvents[k]!.above;
    const key = fieldKey(top);
    const points: PathPoint[] = [top];
    while (next >= 0 && steps[next]!.T >= top.T - EDGE) next--;
    for (; next >= 0 && steps[next]!.T > bottom.T + EDGE; next--) {
      const p = atStep(next);
      if (fieldKey(p) !== key) {
        throw new PathError(
          `X₀ = ${X}: ${fieldKey(p)} at ${p.T} K inside a leg of ${key} ` +
            `(${top.T.toFixed(4)}–${bottom.T.toFixed(4)} K)`,
        );
      }
      points.push(p);
    }
    if (fieldKey(bottom) !== key) {
      throw new PathError(
        `X₀ = ${X}: a leg of ${key} ends in ${fieldKey(bottom)} at ${bottom.T.toFixed(4)} K`,
      );
    }
    points.push(bottom);
    legs.push({ points });
  }
  return { X0: X, Ttop: window.Tmax, Tbottom: window.Tmin, legs, events: pathEvents };
}

/** Whether a path event is an isothermal reaction, with a thermal arrest: not a boundary, not a critical point. */
export const isothermal = (e: PathEvent) => e.event !== null && e.kind !== "critical";
