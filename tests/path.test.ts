// The cooling path's physics (plan §9 phase 22): the path, its enthalpy and cooling curve, and
// the ledger of constituents.

import { describe, expect, it, vi } from "vitest";
import { boundaries } from "../src/physics/boundaries";
import { constituentsAt, ledger, type Ledger } from "../src/physics/constituents";
import {
  coolingCurve,
  CP,
  enthalpy,
  latentEnthalpy,
  temperatureAt,
  timeAt,
} from "../src/physics/enthalpy";
import { INVARIANT_KINDS, isCongruent, isInvariant, scan, type Scan } from "../src/physics/events";
import { COMPOUND, LIQUID, phaseAt, SOLID, type Params, type Phase } from "../src/physics/gibbs";
import { sliceHull } from "../src/physics/hull";
import { leverFractions } from "../src/physics/lever";
import {
  coolingPath,
  crosses,
  fieldKey,
  isothermal,
  PathError,
  type CoolingPath,
  type PathDiagram,
  type PathPoint,
} from "../src/physics/path";
import { compoundPreset, PANELS, preset, PRESETS, type PresetId } from "../src/physics/presets";
import type { PlotWindow } from "../src/physics/plotWindow";

// B24: refineTie can be made to fail, to check that a crossing with no refined tie line throws.
const failing = vi.hoisted(() => ({ refine: false }));
vi.mock("../src/physics/hull", async (importActual) => {
  const actual = await importActual<typeof import("../src/physics/hull")>();
  return {
    ...actual,
    refineTie: (...a: Parameters<typeof actual.refineTie>) =>
      failing.refine ? null : actual.refineTie(...a),
  };
});

interface Sys {
  id: string;
  params: Params;
  window: PlotWindow;
}

/** Every preset, and the grid systems that are not presets. */
const SYSTEMS: Sys[] = [
  ...PRESETS.map(({ id, params, window }) => ({ id, params, window })),
  ...Object.entries(PANELS)
    .filter(([id]) => !PRESETS.some((p) => p.id === id))
    .map(([id, s]) => ({ id: `(${id})`, ...s })),
];

const diagrams = new Map<string, PathDiagram>();
function diagramOf(sys: Sys): PathDiagram {
  let d = diagrams.get(sys.id);
  if (!d) {
    const s: Scan = scan(sys.params, sys.window);
    d = { scan: s, boundaries: boundaries(s) };
    diagrams.set(sys.id, d);
  }
  return d;
}

/** X₀ = 0, 0.05, …, 1, and the compound's X_c. */
const X0s = (sys: Sys) => {
  const xs = Array.from({ length: 21 }, (_, k) => k / 20);
  if (sys.params.compound) xs.push(sys.params.compound.Xc);
  return xs;
};

const cases = SYSTEMS.flatMap((sys) => X0s(sys).map((X0) => [sys.id, X0, sys] as const));

const pathOf = (sys: Sys, X0: number) => coolingPath(sys.params, diagramOf(sys), X0);
const points = (path: CoolingPath) => path.legs.flatMap((l) => l.points);
const sys = (id: PresetId): Sys => ({ ...preset(id), id });

/** H_lat from the hull at T alone, not from the path. */
function hullLatent(params: Params, T: number, X0: number): number {
  const l = leverFractions(X0, sliceHull(params, T).fields);
  if (l.kind === "invariant") throw new Error("an invariant among a hull's fields");
  return latentEnthalpy(params, { T, phases: l.phases });
}

/** A path's fractions sum to 1 and reproduce its X₀, T falls, and each leg keeps one field. */
function expectSound(path: CoolingPath) {
  expect(path.legs.length).toBe(path.events.length + 1);
  // The worst of each check over the points, so that a case is a handful of assertions.
  let [df, dX, fMin, rise] = [0, 0, 0, -Infinity];
  let T = Infinity;
  for (const p of points(path)) {
    df = Math.max(df, Math.abs(p.phases.reduce((a, q) => a + q.f, 0) - 1));
    dX = Math.max(dX, Math.abs(p.phases.reduce((a, q) => a + q.f * q.X, 0) - path.X0));
    fMin = Math.min(fMin, ...p.phases.map((q) => q.f));
    rise = Math.max(rise, p.T - T);
    T = p.T;
  }
  expect(df).toBeLessThan(1e-12);
  expect(dX).toBeLessThan(1e-10);
  expect(fMin).toBe(0);
  expect(rise).toBeLessThanOrEqual(0);
  for (const leg of path.legs) {
    expect(new Set(leg.points.map(fieldKey)).size).toBe(1);
  }
}

describe("coolingPath", () => {
  it.each(cases)("%s at X₀ = %s: every point's fractions sum to 1 and reproduce X₀", (_, X0, s) => {
    expectSound(pathOf(s, X0));
  });

  it("(h) at X₀ = 0.3: the liquidus, then the eutectic, from the scan's events and boundaries", () => {
    const h = sys("h");
    const path = pathOf(h, 0.3);
    expect(path.events.map((e) => e.kind)).toEqual(["liquidus", "eutectic"]);
    const [liquidus, eutectic] = path.events;
    const scanned = diagramOf(h).scan.events.find((e) => e.kind === "eutectic")!;
    expect(eutectic!.T).toBe(scanned.T);
    expect(eutectic!.event).toBe(scanned);
    // The liquidus where the L + α field's liquid end is X₀, between two of the boundary's points.
    expect(fieldKey(liquidus!.above)).toBe(LIQUID);
    expect(fieldKey(liquidus!.below)).toBe(`${SOLID}|${LIQUID}`);
    expect(liquidus!.below.phases[1]!.X).toBeCloseTo(0.3, 13);
    const line = diagramOf(h).boundaries.find(
      (b) => b.phases.join() === `${SOLID},${LIQUID}` && b.side === 1,
    )!;
    // The liquid end moves towards A as T rises.
    const k = line.points.findIndex((p) => p.X < 0.3);
    expect(liquidus!.T).toBeGreaterThan(line.points[k - 1]!.T);
    expect(liquidus!.T).toBeLessThan(line.points[k]!.T);
  });

  it("each path event's mixture above and below lies at its T, and each boundary on X₀", () => {
    for (const s of SYSTEMS) {
      for (const X0 of X0s(s)) {
        const path = pathOf(s, X0);
        for (const e of path.events) {
          expect(e.above.T).toBe(e.T);
          expect(e.below.T).toBe(e.T);
          if (e.event) {
            expect(diagramOf(s).scan.events).toContain(e.event);
            expect(e.kind).toBe(e.event.kind);
          } else {
            // A boundary: one side is one phase at X₀, the other a tie line ending there.
            const tie = [e.above, e.below].find((p) => p.phases.length === 2)!;
            const ends = tie.phases.map((q) => q.X);
            expect(Math.min(...ends.map((x) => Math.abs(x - path.X0)))).toBeLessThan(1e-12);
          }
        }
      }
    }
  });

  it("names the boundaries from the fields on each side", () => {
    expect(pathOf(sys("n"), 0.5).events.map((e) => e.kind)).toEqual(["liquidus", "solidus"]);
    // (j) at X₀ = 0.3: the solid's dome under a lens.
    expect(pathOf({ id: "(j)", ...PANELS.j }, 0.3).events.map((e) => e.kind)).toEqual([
      "liquidus",
      "solidus",
      "solvus",
    ]);
    // (e): into the liquid's dome, a monotectic and a eutectic.
    expect(pathOf(sys("e"), 0.4).events.map((e) => e.kind)).toEqual([
      "binodal",
      "monotectic",
      "eutectic",
    ]);
  });
});

/** Numerical ∂g/∂T of a phase at X, kJ/(mol·K). */
function gOf(p: Phase, X: number): number {
  if (p.kind === "point") return p.g;
  const xy = X * (1 - X);
  const ent = X * Math.log(X) + (1 - X) * Math.log1p(-X);
  return (1 - X) * p.gA + X * p.gB + p.alpha * xy + 8.314462618e-3 * p.T * ent;
}

/** X₀ at the edges of B11 (plan §13.1): next to 0 and 1, the points, and each invariant's ends. */
function edgeX0s(sys: Sys): [string, number][] {
  const out: [string, number][] = [];
  for (const d of [1e-12, 1e-10, 1e-9, 3e-9]) out.push([`${d}`, d], [`1 − ${d}`, 1 - d]);
  for (const e of diagramOf(sys).scan.events) {
    const X = e.points[0]!.X;
    if (isInvariant(e)) {
      // Each of its points, which the X₀ drag pulls onto (cutDrag.ts), and next to it, where a
      // boundary meets it within the scan's resolution.
      for (const [j, pt] of e.points.entries()) {
        for (const d of [0, 1e-12, -1e-12, 1e-9, -1e-9, 1e-8, -1e-8]) {
          out.push([`${e.kind}'s point ${j} + ${d}`, pt.X + d]);
        }
      }
    } else if (isCongruent(e)) {
      out.push([`${e.kind} − 1e-9`, X - 1e-9], [`${e.kind}`, X], [`${e.kind} + 1e-9`, X + 1e-9]);
    }
  }
  return out;
}

describe("coolingPath at the edges (B11)", () => {
  it.each(SYSTEMS.map((s) => [s.id, s] as const))(
    "%s: next to 0, 1 and each congruent point, and on and next to each invariant's points",
    (_, s) => {
      for (const [, X0] of edgeX0s(s)) expectSound(pathOf(s, X0));
    },
  );

  it("solves X₀ next to 0, 1 or a congruent point on it", () => {
    const h = sys("h");
    const kinds = (X0: number) => pathOf(h, X0).events.map((e) => `${e.kind}@${e.T}`);
    expect(pathOf(h, 1e-9).X0).toBe(0);
    expect(kinds(1e-9)).toEqual(kinds(0));
    expect(pathOf(h, 1 - 1e-9).X0).toBe(1);
    expect(pathOf(h, 3e-9).X0).toBe(3e-9);
    // c1's congruent maximum at X_c = 0.5.
    expect(pathOf(sys("c1"), 0.5 + 1e-9).X0).toBe(0.5);
  });

  it("(h) at the eutectic's left end: the eutectic with no liquid left, then the solvus's field", () => {
    const h = sys("h");
    const e = diagramOf(h).scan.events.find((q) => q.kind === "eutectic")!;
    const path = pathOf(h, e.points[0]!.X);
    const at = path.events.find((q) => q.event === e)!;
    expect(fieldKey(at.above)).toBe(`${SOLID}|${LIQUID}`);
    expect(at.above.phases[1]!.f).toBe(0);
    expect(fieldKey(at.below)).toBe(`${SOLID}|${SOLID}`);
  });
});

describe("coolingPath on an invariant's middle point", () => {
  it.each(["p1", "p2", "p3", "p4", "c6", "c8"] as const)(
    "%s: the peritectic leaves its middle phase alone, at the tie line below",
    (id) => {
      const s = sys(id);
      for (const e of diagramOf(s).scan.events.filter((q) => q.kind === "peritectic")) {
        const path = pathOf(s, e.points[1]!.X);
        const at = path.events.find((q) => q.event === e)!;
        expect(at.below.phases.find((q) => q.f > 0)!.phase).toBe(e.points[1]!.phase);
        expect(at.below.phases.filter((q) => q.f > 0)).toHaveLength(1);
      }
    },
  );

  it("c8: the metatectic's middle phase, all of it, reacts below", () => {
    const s = sys("c8");
    const e = diagramOf(s).scan.events.find((q) => q.kind === "metatectic")!;
    const path = pathOf(s, e.points[1]!.X);
    expectSound(path);
    expect(path.events.some((q) => q.event === e)).toBe(true);
  });
});

describe("solveCrossing (B24)", () => {
  it("throws PathError when no tie line at the crossing can be refined", () => {
    const h = sys("h");
    expect(pathOf(h, 0.3).events.map((e) => e.kind)).toEqual(["liquidus", "eutectic"]);
    failing.refine = true;
    try {
      expect(() => pathOf(h, 0.3)).toThrow(PathError);
    } finally {
      failing.refine = false;
    }
  });
});

describe("crosses", () => {
  const pts = (...Xs: number[]) => Xs.map((X, k) => ({ X, T: k }));
  it("counts a sign change, and a vertex on X₀ only where the polyline passes or ends", () => {
    expect(crosses(pts(0.4, 0.6), 0, 0.5)).toBe(true);
    expect(crosses(pts(0.4, 0.45), 0, 0.5)).toBe(false);
    // Touching X₀ at a vertex (< 0, 0, < 0) is no crossing on either segment.
    expect(crosses(pts(0.4, 0.5, 0.4), 0, 0.5)).toBe(false);
    expect(crosses(pts(0.4, 0.5, 0.4), 1, 0.5)).toBe(false);
    // Passing through it (< 0, 0, > 0) is one, on the segment below the vertex.
    expect(crosses(pts(0.4, 0.5, 0.6), 0, 0.5)).toBe(true);
    expect(crosses(pts(0.4, 0.5, 0.6), 1, 0.5)).toBe(false);
    // Ending or starting on X₀ is one.
    expect(crosses(pts(0.4, 0.5), 0, 0.5)).toBe(true);
    expect(crosses(pts(0.5, 0.6), 0, 0.5)).toBe(true);
  });
});

describe("enthalpy", () => {
  it.each(["h", "c1", "c3", "c8"] as const)(
    "%s: h = g − T ∂g/∂T for every phase, independent of T",
    (id) => {
      const { params } = id === "h" ? preset(id) : compoundPreset(id);
      for (const phase of [LIQUID, SOLID, ...(params.compound ? [COMPOUND] : [])]) {
        for (const X of [0.1, 0.37, 0.5, 0.8]) {
          for (const T of [400, 900, 1500]) {
            const dT = 1e-3;
            const g = (t: number) => gOf(phaseAt(params, phase, t), X);
            const h = g(T) - (T * (g(T + dT) - g(T - dT))) / (2 * dT);
            const Xh = phase === COMPOUND && params.compound!.width === "line" ? 0.5 : X;
            expect(enthalpy(params, phase, Xh)).toBeCloseTo(h, 6);
          }
        }
      }
    },
  );

  /** The closed form `enthalpy` had before it read g from `phaseAt` (plan §13.2 CR6). */
  function closedForm(params: Params, phase: string, X: number): number {
    const dhA = (params.TmA * params.dsA) / 1000;
    const dhB = (params.TmB * params.dsB) / 1000;
    const xy = X * (1 - X);
    if (phase === LIQUID) return params.alphaL * xy;
    if (phase === SOLID) return -(1 - X) * dhA - X * dhB + params.alphaS * xy;
    const c = params.compound!;
    if (c.width === "line") return -(1 - c.Xc) * dhA - c.Xc * dhB + c.dhf;
    const ah = c.dhf - c.alphaG * c.Xc * c.Xc;
    const bh = c.dhf - c.alphaG * (1 - c.Xc) * (1 - c.Xc);
    return -(1 - X) * (dhA - ah) - X * (dhB - bh) + c.alphaG * xy;
  }

  it("matches its former closed form within 10⁻⁹ on every preset", () => {
    for (const { params } of [...PRESETS, ...Object.values(PANELS)]) {
      for (const phase of [LIQUID, SOLID, ...(params.compound ? [COMPOUND] : [])]) {
        for (let k = 0; k <= 20; k++) {
          const X = k / 20;
          expect(Math.abs(enthalpy(params, phase, X) - closedForm(params, phase, X))).toBeLessThan(
            1e-9,
          );
        }
      }
    }
  });

  it.each(cases)(
    "%s at X₀ = %s: H is continuous at boundaries and every arrest gives off heat",
    (_, X0, s) => {
      const path = pathOf(s, X0);
      const H = (p: PathPoint) => latentEnthalpy(s.params, p);
      for (const e of path.events) {
        const L = H(e.above) - H(e.below);
        if (isothermal(e)) expect(L).toBeGreaterThan(0);
        else expect(Math.abs(L)).toBeLessThan(1e-4); // 0.1 J/mol
      }
      // dH/dT ≥ C_p on every leg: H_lat never rises on cooling.
      let rise = -Infinity;
      for (const leg of path.legs) {
        for (let k = 1; k < leg.points.length; k++) {
          rise = Math.max(rise, H(leg.points[k]!) - H(leg.points[k - 1]!));
        }
      }
      expect(rise).toBeLessThan(1e-9);
    },
  );

  it.each(cases)("%s at X₀ = %s: the energy balance", (_, X0, s) => {
    const path = pathOf(s, X0);
    const curve = coolingCurve(s.params, path);
    const { Tmin, Tmax } = s.window;
    // H(T_top) − H(T_bottom), with each H_lat from the hull at that T alone…
    const drop =
      CP * (Tmax - Tmin) + hullLatent(s.params, Tmax, X0) - hullLatent(s.params, Tmin, X0);
    // …equals the arrests' heat plus the latent change along the legs, plus the sensible heat.
    const latent =
      curve.arrests.reduce((a, r) => a + r.L, 0) +
      path.legs.reduce(
        (a, l) =>
          a + latentEnthalpy(s.params, l.points[0]!) - latentEnthalpy(s.params, l.points.at(-1)!),
        0,
      ) +
      path.events
        .filter((e) => !isothermal(e))
        .reduce(
          (a, e) => a + latentEnthalpy(s.params, e.above) - latentEnthalpy(s.params, e.below),
          0,
        );
    expect(latent + CP * (Tmax - Tmin)).toBeCloseTo(drop, 7);
    expect(curve.duration).toBeCloseTo(drop, 7);
  });

  it("the ideal lens: the latent heat from liquidus to solidus is (1 − X₀) Δh_A + X₀ Δh_B", () => {
    const n = sys("n");
    for (const X0 of [0.1, 0.3, 0.5, 0.9]) {
      const path = pathOf(n, X0);
      expect(path.events.map((e) => e.kind)).toEqual(["liquidus", "solidus"]);
      const [liq, sol] = path.events;
      const L = latentEnthalpy(n.params, liq!.below) - latentEnthalpy(n.params, sol!.above);
      expect(L).toBeCloseTo(((1 - X0) * 800 * 10 + X0 * 1200 * 10) / 1000, 10);
    }
  });

  it("the degenerate X₀: pure A and B, c1 at X_c, a congruent minimum", () => {
    const h = sys("h");
    for (const [X0, Tm, dh] of [
      [0, 800, 8],
      [1, 1200, 12],
    ] as const) {
      const path = pathOf(h, X0);
      const curve = coolingCurve(h.params, path);
      expect(path.events.map((e) => e.kind)).toEqual(["melting"]);
      expect(curve.arrests).toHaveLength(1);
      expect(curve.arrests[0]!.T).toBe(Tm);
      expect(curve.arrests[0]!.L).toBeCloseTo(dh, 12);
    }
    const c1: Sys = { ...compoundPreset("c1"), id: "c1" };
    const atXc = pathOf(c1, 0.5);
    const curve = coolingCurve(c1.params, atXc);
    expect(atXc.events.map((e) => e.kind)).toEqual(["maximum"]);
    expect(curve.arrests[0]!.T).toBeCloseTo(1015.03, 2);
    expect(curve.arrests[0]!.L).toBeCloseTo(
      enthalpy(c1.params, LIQUID, 0.5) - enthalpy(c1.params, COMPOUND, 0.5),
      12,
    );
    expect(fieldKey(atXc.legs[1]!.points[0]!)).toBe(COMPOUND);
    // (m)'s minimum, at its own X.
    const m = sys("m");
    const min = diagramOf(m).scan.events.find((e) => e.kind === "minimum")!;
    const atMin = pathOf(m, min.points[0]!.X);
    expect(atMin.events.map((e) => e.kind)).toEqual(["minimum"]);
    const L = coolingCurve(m.params, atMin).arrests[0]!.L;
    const X = min.points[0]!.X;
    expect(L).toBeCloseTo(enthalpy(m.params, LIQUID, X) - enthalpy(m.params, SOLID, X), 12);
  });

  it("an incongruent line compound at X_c: one peritectic arrest", () => {
    const c2: Sys = { ...compoundPreset("c2"), id: "c2" };
    const path = pathOf(c2, 0.5);
    expect(path.events.map((e) => e.kind)).toEqual(["liquidus", "peritectic"]);
    expect(fieldKey(path.legs.at(-1)!.points[0]!)).toBe(COMPOUND);
  });

  it("the time axis: t rises from 0, holds T at each arrest, and the lookups invert", () => {
    const h = sys("h");
    const curve = coolingCurve(h.params, pathOf(h, 0.3));
    expect(curve.points[0]!.t).toBe(0);
    const [arrest] = curve.arrests;
    expect(arrest!.t1 - arrest!.t0).toBeCloseTo(arrest!.L, 12);
    expect(temperatureAt(curve, 0.5 * (arrest!.t0 + arrest!.t1))).toBe(arrest!.T);
    expect(timeAt(curve, arrest!.T)).toBe(arrest!.t0);
    for (const T of [1400, 900, 640, 500, 301]) {
      expect(temperatureAt(curve, timeAt(curve, T))).toBeCloseTo(T, 9);
    }
    // One-phase legs are straight with slope −Q̇ / C_p.
    expect(timeAt(curve, 1400) - timeAt(curve, 1450)).toBeCloseTo(50 * CP, 9);
    expect(timeAt(curve, 1e4)).toBe(0);
    expect(timeAt(curve, 0)).toBe(curve.duration);
  });
});

/** Each ledger phase's total over the constituents in a row. */
function totals(l: Ledger, row: number): Map<number, number> {
  const out = new Map<number, number>();
  l.slots.forEach((s, k) =>
    out.set(s.phase, (out.get(s.phase) ?? 0) + (l.rows[row]!.amounts[k] ?? 0)),
  );
  return out;
}

describe("ledger", () => {
  it.each(cases)(
    "%s at X₀ = %s: each phase's total equals its lever fraction at every point",
    (_, X0, s) => {
      const path = pathOf(s, X0);
      const l = ledger(path);
      const pts = points(path);
      expect(l.rows).toHaveLength(pts.length);
      let [unmatched, off, gone, least] = [0, 0, 0, 0];
      pts.forEach((p, k) => {
        const t = totals(l, k);
        const present = new Set<number>();
        for (const q of p.phases) {
          // The ledger phase of each of the mixture's phases, by its composition in the row.
          const id = l.rows[k]!.X.findIndex(
            (X, j) => X === q.X && l.phases[j]!.phase === q.phase && !present.has(j),
          );
          if (id < 0) unmatched++;
          present.add(id);
          off = Math.max(off, Math.abs((t.get(id) ?? 0) - q.f));
        }
        for (const [id, a] of t) if (!present.has(id)) gone = Math.max(gone, Math.abs(a));
        least = Math.min(least, ...l.rows[k]!.amounts);
      });
      expect(unmatched).toBe(0);
      expect(off).toBeLessThan(1e-9);
      expect(gone).toBe(0);
      expect(least).toBe(0);
    },
  );

  const at = (id: PresetId, X0: number, T: number) => {
    const s = sys(id);
    const l = ledger(pathOf(s, X0));
    return constituentsAt(l, T).map((c) => ({
      kind: c.constituent.kind,
      event: c.constituent.event,
      phases: c.phases.map((p) => p.phase).join("+"),
      total: c.total,
    }));
  };

  it("(h) at X₀ = 0.3: all liquid, then primary α in the liquid, then primary α and a eutectic colony", () => {
    expect(at("h", 0.3, 1000)).toEqual([{ kind: "liquid", event: null, phases: LIQUID, total: 1 }]);
    const above = at("h", 0.3, 640);
    expect(above.map((c) => c.kind).sort()).toEqual(["liquid", "primary"]);
    // At the eutectic's T the reaction is complete; below it the solvus moves, and β comes out of
    // both holders of α: as precipitates in the primary grains, on the lamellae in the colony.
    const Te = diagramOf(sys("h")).scan.events.find((q) => q.kind === "eutectic")!.T;
    expect(at("h", 0.3, Te).map((c) => c.kind)).toEqual(["primary", "colony"]);
    const below = at("h", 0.3, 630);
    expect(below.map((c) => c.kind)).toEqual(["primary", "colony", "precipitates"]);
    const colony = below.find((c) => c.kind === "colony")!;
    expect(colony.event).toBe("eutectic");
    expect(colony.phases).toBe(`${SOLID}+${SOLID}`);
    // The colony is the liquid just above the eutectic: (0.3 − X_α) / (X_e − X_α).
    const e = diagramOf(sys("h")).scan.events.find((q) => q.kind === "eutectic")!;
    const [a, L] = e.points;
    expect(colony.total).toBeCloseTo((0.3 - a!.X) / (L!.X - a!.X), 3);
  });

  it("takes a shrinking phase from each holder in proportion to what it holds", () => {
    // (h) at X₀ = 0.3 below the eutectic: α in the primary grains and in the colony keep their
    // ratio all the way down, and the β each gives up stays with it.
    const l = ledger(pathOf(sys("h"), 0.3));
    const Te = diagramOf(sys("h")).scan.events.find((q) => q.kind === "eutectic")!.T;
    const alphaIn = (T: number, kind: string) =>
      constituentsAt(l, T)
        .filter((c) => c.constituent.kind === kind)
        .flatMap((c) => c.phases)
        .filter((p) => p.X < 0.5)
        .reduce((a, p) => a + p.f, 0);
    const ratio = (T: number) => alphaIn(T, "primary") / alphaIn(T, "colony");
    for (const T of [600, 500, 400, 300]) expect(ratio(T)).toBeCloseTo(ratio(Te), 9);
    const precipitates = constituentsAt(l, 300).find((c) => c.constituent.kind === "precipitates")!;
    expect(l.constituents[precipitates.constituent.host!]!.kind).toBe("primary");
  });

  it("follows each kind of event's rule", () => {
    const kinds = (id: Parameters<typeof at>[0], X0: number, T: number) =>
      at(id, X0, T).map((c) => `${c.kind}${c.event ? `(${c.event})` : ""}`);
    // A peritectic: a β shell on the primary α.
    expect(kinds("p1", 0.25, 840)).toContain("shell(peritectic)");
    // A metatectic: new grains in the old, liquid in pockets.
    const c8 = kinds("c8", 0.6, 1400);
    expect(c8).toContain("primary(metatectic)");
    expect(c8).toContain("pockets(metatectic)");
    // A eutectoid and a monotectoid: colonies in place.
    expect(kinds("c4", 0.4, 400)).toContain("colony(eutectoid)");
    expect(kinds("c9", 0.5, 840)).toContain("colony(monotectoid)");
    // A peritectoid: rims.
    expect(kinds("c5", 0.3, 480)).toContain("rim(peritectoid)");
    // A syntectic: rims on the droplets.
    expect(kinds("k", 0.5, 1350)).toContain("rim(syntectic)");
    // (e) at X₀ = 0.4: droplets in the liquid's dome, which its monotectic consumes into the solid.
    expect(kinds("e", 0.4, 1100)).toEqual(["liquid", "droplets"]);
    expect(kinds("e", 0.4, 1000)).toEqual(["liquid", "primary(monotectic)"]);
    // A solvus: precipitates in the grains.
    expect(kinds("h", 0.05, 400)).toContain("precipitates");
    // A congruent transformation: the grains change phase in place.
    const c7 = at("c7", 0.5, 600);
    expect(c7).toEqual([{ kind: "primary", event: null, phases: COMPOUND, total: 1 }]);
  });

  it("looks up T between rows, with the reaction complete at an event's T", () => {
    const h = sys("h");
    const path = pathOf(h, 0.3);
    const l = ledger(path);
    const Te = path.events[1]!.T;
    expect(constituentsAt(l, Te).map((c) => c.constituent.kind)).toEqual(["primary", "colony"]);
    const sum = (T: number) => constituentsAt(l, T).reduce((a, c) => a + c.total, 0);
    for (const T of [1499.5, 900.25, 640.7, 300]) expect(sum(T)).toBeCloseTo(1, 12);
  });
});

it("the invariant kinds the ledger's table covers are the scan's", () => {
  expect([...INVARIANT_KINDS].sort()).toEqual(
    [
      "eutectic",
      "eutectoid",
      "metatectic",
      "monotectic",
      "monotectoid",
      "peritectic",
      "peritectoid",
      "syntectic",
    ].sort(),
  );
});
