// The cooling path of plan §9 phase 22: one overall composition X₀ followed down the window in
// equilibrium. At each of the scan's steps the field that holds X₀ comes from `lever` on the
// step's stored hull, never a new hull. Where the field changes, a *path event*: an isothermal
// reaction or a critical point from the scan's events, or a boundary of a field, whose T comes
// from intersecting X₀ with the diagram's boundaries and then solving the tie line's end onto X₀.
// Between two path events the field is fixed: a *leg*.

import {
  isCongruent,
  isInvariant,
  type DiagramEvent,
  type EventKind,
  type Scan,
  type TieAt,
} from "./events";
import type { NameRules } from "./fields";
import { LIQUID, phaseAt, type Params, type PhaseId } from "./gibbs";
import { refineTie, type Field, type TieEnd } from "./hull";
import { lever } from "./lever";
import type { Boundary, BoundaryPoint } from "./boundaries";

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

/**
 * X₀ lies this close to 0 or 1 to be solved there (B11, plan §13.1), and to a point's X to take
 * part in it. Near 0 and 1 the liquidus can fall steeply ((a): 0.7 mK at X₀ = 10⁻⁹), so only
 * rounding is snapped.
 */
const ON_POINT = 1e-9;
/**
 * A congruent or critical point's X snaps from this far. Its boundaries meet with zero slope, so
 * that X₀ this close crosses them within about 10⁻⁹ K of the point's T, far below the scan's
 * resolution: from 10⁻⁹ to 5·10⁻⁸ off a congruent point the crossings could not be solved.
 */
const ON_EXTREMUM = 1e-6;
/**
 * Steps this close to a leg's ends belong to the end's own solve, K. Wider than
 * boundaries.ts's `EDGE`, which only splits steps at an event's exact T: a leg's end is a
 * boundary solve, which the stepped hull can lag by a fraction of a mK.
 */
const LEG_EDGE = 1e-6;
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

/**
 * The mixture without a phase of zero fraction: X₀ on a tie line's end, at an invariant's outer
 * end, lies in the end's phase alone, as the leg on that side may have it.
 */
function withoutEmpty(p: PathPoint): PathPoint {
  const phases = p.phases.filter((q) => q.f > 0);
  return phases.length === p.phases.length ? p : { T: p.T, phases };
}

/** `p`, or `p` without its empty phase, in the field `key`; null if neither is. */
function inField(p: PathPoint, key: string): PathPoint | null {
  if (fieldKey(p) === key) return p;
  const q = withoutEmpty(p);
  return fieldKey(q) === key ? q : null;
}

/** Whether X₀ takes part in the scan's event, and so the path has it as an event. */
function onPath(e: DiagramEvent, X0: number): boolean {
  if (isInvariant(e)) return e.points[0]!.X <= X0 && X0 <= e.points[2]!.X;
  return Math.abs(X0 - e.points[0]!.X) <= ON_POINT;
}

/** X₀ snapped onto 0, 1 or a congruent or critical point's X near it, else X₀ itself. */
function snapX0(events: readonly DiagramEvent[], X0: number): number {
  const ends = [0, 1].filter((X) => Math.abs(X0 - X) <= ON_POINT);
  const points = events
    .filter((e) => isCongruent(e) || e.kind === "critical")
    .map((e) => e.points[0]!.X)
    .filter((X) => Math.abs(X0 - X) <= ON_EXTREMUM);
  const near = [...ends, ...points].sort((a, b) => Math.abs(X0 - a) - Math.abs(X0 - b));
  return near[0] ?? X0;
}

/** The mixtures just above and below a scan event that X₀ takes part in. */
function eventSides(e: DiagramEvent, X0: number): { above: PathPoint; below: PathPoint } {
  if (isInvariant(e)) {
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
  // A vertex on X₀ is the crossing.
  const vertex = fb === 0 ? i + 1 : fa === 0 ? i : -1;
  if (vertex >= 0) {
    const at = (pts: Boundary["points"], phase: PhaseId) => ({ phase, X: pts[vertex]!.X });
    return { T: own.points[vertex]!.T, ends: [at(left.points, p), at(right.points, q)] };
  }
  let best: Crossing | null = null;
  let converged = false;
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
    // At a steep boundary (near a critical point or a congruent one) the bracket in T closes
    // before the end's X does.
    converged = Math.abs(f) <= X_TOL || tb - ta <= 1e-12 * T;
    if (converged) break;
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
  if (!best || !converged) {
    throw new PathError(
      `X₀ = ${X0}: the crossing of ${p}|${q} between ${T0.toFixed(4)} and ` +
        `${T1.toFixed(4)} K did not converge`,
    );
  }
  return best;
}

/** −1, 0 or 1 by the side of X₀ that `X` lies on. */
const sideOf = (X: number, X0: number) => Math.sign(X - X0);

/**
 * Whether segment i of `pts` crosses X₀: its ends lie on opposite sides, or its upper end lies on
 * X₀ and the polyline goes on to the other side or stops there, or the polyline starts on X₀.
 * A vertex that only touches X₀ is no crossing.
 */
export function crosses(pts: readonly BoundaryPoint[], i: number, X0: number): boolean {
  const a = sideOf(pts[i]!.X, X0);
  const b = sideOf(pts[i + 1]!.X, X0);
  if (a * b < 0) return true;
  if (b === 0 && a !== 0) {
    const after = pts.slice(i + 2).find((p) => sideOf(p.X, X0) !== 0);
    return after === undefined || sideOf(after.X, X0) !== a;
  }
  return a === 0 && i === 0 && b !== 0;
}

/** A boundary event, with the segment of the boundary it crosses. */
interface BoundaryCrossing {
  event: PathEvent;
  segment: [BoundaryPoint, BoundaryPoint];
}

/** The boundary events of X₀: where it crosses a boundary of the diagram, T decreasing. */
function boundaryEvents(
  params: Params,
  boundaries: readonly Boundary[],
  X0: number,
): BoundaryCrossing[] {
  const out: BoundaryCrossing[] = [];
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
        if (!crosses(pts, i, X0) || !(pts[i + 1]!.T > pts[i]!.T)) continue;
        const da = pts[i]!.X - X0;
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
          event: {
            kind: boundaryKind(own.phases[side], own.phases),
            T,
            above: insideBelow ? one : tie,
            below: insideBelow ? tie : one,
            event: null,
          },
          segment: [pts[i]!, pts[i + 1]!],
        });
      }
    }
  }
  return out;
}

/**
 * Whether a boundary crossing is the reaction `e` itself: its segment ends at e's point, at X₀.
 * Such a crossing is solved onto that end, and e already holds the change of field.
 */
const atReaction = (b: BoundaryCrossing, e: PathEvent, X0: number) =>
  b.segment.some((p) => p.T === e.T && Math.abs(p.X - X0) <= ON_POINT);

/**
 * The cooling path of X₀ (clamped into [0, 1]) through the diagram of `params`, from the top of
 * its scan's window to the bottom. X₀ next to 0, 1 or a point's X is solved there (`snapX0`),
 * and the path's `X0` is the composition solved.
 */
export function coolingPath(params: Params, diagram: PathDiagram, X0: number): CoolingPath {
  const { steps, events, window } = diagram.scan;
  const X = snapX0(events, Math.min(1, Math.max(0, X0)));

  const reactions: PathEvent[] = events
    .filter((e) => onPath(e, X))
    .map((e) => ({ kind: e.kind, T: e.T, ...eventSides(e, X), event: e }));
  const crossings: PathEvent[] = boundaryEvents(params, diagram.boundaries, X)
    .filter((b) => !reactions.some((e) => atReaction(b, e, X)))
    .map((b) => b.event);
  const pathEvents = [...reactions, ...crossings].sort((a, b) => b.T - a.T);

  const atStep = (k: number) => {
    const s = steps[k]!;
    return mixture(s.T, X, s.hull.fields);
  };
  const legs: Leg[] = [];
  let next = steps.length - 1;
  for (let k = 0; k <= pathEvents.length; k++) {
    const above = k === 0 ? atStep(steps.length - 1) : pathEvents[k - 1]!.below;
    const below = k === pathEvents.length ? atStep(0) : pathEvents[k]!.above;
    const inner: PathPoint[] = [];
    while (next >= 0 && steps[next]!.T >= above.T - LEG_EDGE) next--;
    for (; next >= 0 && steps[next]!.T > below.T + LEG_EDGE; next--) inner.push(atStep(next));
    // The leg's field: its steps', or with none its ends' (an empty phase dropped if need be).
    const keys = inner[0] ? [fieldKey(inner[0])] : [fieldKey(above), fieldKey(withoutEmpty(above))];
    const key = keys.find((q) => inField(above, q) && inField(below, q)) ?? keys[0]!;
    const top = inField(above, key);
    const bottom = inField(below, key);
    const stray = inner.find((p) => fieldKey(p) !== key);
    if (!top || stray) {
      const p = stray ?? above;
      throw new PathError(
        `X₀ = ${X}: ${fieldKey(p)} at ${p.T} K inside a leg of ${key} ` +
          `(${above.T.toFixed(4)}–${below.T.toFixed(4)} K)`,
      );
    }
    if (!bottom) {
      throw new PathError(
        `X₀ = ${X}: a leg of ${key} ends in ${fieldKey(below)} at ${below.T.toFixed(4)} K`,
      );
    }
    if (k > 0) pathEvents[k - 1]!.below = top;
    if (k < pathEvents.length) pathEvents[k]!.above = bottom;
    legs.push({ points: [top, ...inner, bottom] });
  }
  // X₀ on an invariant's outer end at a line compound's X_c (the compound above and below) takes
  // no part in it: such an event, with the same field on both sides, joins its two legs.
  for (let k = pathEvents.length - 1; k >= 0; k--) {
    const { above, below } = pathEvents[k]!;
    const same =
      fieldKey(above) === fieldKey(below) &&
      above.phases.every((p, j) => Math.abs(p.X - below.phases[j]!.X) <= ON_POINT);
    if (!same) continue;
    const [upper, lower] = [legs[k]!, legs[k + 1]!];
    legs.splice(k, 2, { points: [...upper.points.slice(0, -1), ...lower.points.slice(1)] });
    pathEvents.splice(k, 1);
  }
  return { X0: X, Ttop: window.Tmax, Tbottom: window.Tmin, legs, events: pathEvents };
}

/** Whether a path event is an isothermal reaction, with a thermal arrest: not a boundary, not a critical point. */
export const isothermal = (e: PathEvent) => e.event !== null && e.kind !== "critical";
