// The cooling mode's microstructure, layout and series (plan §9 phase 24): the drawn areas against
// the ledger, the grains' seeds over T, the key, the layout's breakpoints and the export's cuts.

import { describe, expect, it } from "vitest";
import { boundaries } from "../src/physics/boundaries";
import { constituentsAt, ledger, type Ledger } from "../src/physics/constituents";
import { scan } from "../src/physics/events";
import { fields, mixtureNames } from "../src/physics/fields";
import { coolingPath } from "../src/physics/path";
import { preset, PRESETS, type Preset, type PresetId } from "../src/physics/presets";
import { coolingSizes } from "../src/ui/coolingLayout";
import { coolingCuts } from "../src/ui/cutSeries";
import { cellsOf, seedsOf } from "../src/ui/micro/geometry";
import { keyLine, keyOf, percentsOf, tintsOf } from "../src/ui/micro/key";
import { layoutMicro, paintedAt, type Piece } from "../src/ui/micro/layout";

/** The ledger of X₀'s path in preset `p`, and its naming rules. */
const cache = new Map<string, { l: Ledger; rules: ReturnType<typeof fields> }>();
function ledgerOf(p: Preset, X0: number) {
  const id = `${p.id}@${X0}`;
  let hit = cache.get(id);
  if (!hit) {
    const s = scan(p.params, p.window);
    const path = coolingPath(p.params, { scan: s, boundaries: boundaries(s) }, X0);
    hit = { l: ledger(path), rules: fields(s) };
    cache.set(id, hit);
  }
  return hit;
}

/** The drawn share of each constituent and each ledger phase, on an n × n grid of the square. */
function drawn(l: Ledger, T: number, X0: number, n = 160) {
  const at = constituentsAt(l, T);
  const micro = layoutMicro(l, at, X0, 240);
  const byConstituent = new Map<number, number>();
  const byPhase = new Map<number, number>();
  let none = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const hit = paintedAt(micro, (i + 0.5) / n, (j + 0.5) / n);
      if (!hit) {
        none += 1 / (n * n);
        continue;
      }
      const c = hit.piece.constituent;
      byConstituent.set(c, (byConstituent.get(c) ?? 0) + 1 / (n * n));
      byPhase.set(hit.phase, (byPhase.get(hit.phase) ?? 0) + 1 / (n * n));
    }
  }
  return { at, byConstituent, byPhase, none };
}

const X0S = [0.1, 0.3, 0.5, 0.7, 0.9];
const cases = PRESETS.flatMap((p) =>
  [...X0S, ...(p.params.compound ? [p.params.compound.Xc] : [])].map(
    (X0) => [p.id, X0, p] as const,
  ),
);

describe("the drawn areas (A1)", () => {
  it.each(cases)(
    "%s at X₀ = %s: each constituent and phase within 2 % of the ledger",
    (_, X0, p) => {
      const { l } = ledgerOf(p, X0);
      const { Tmin, Tmax } = p.window;
      for (const f of [0.85, 0.6, 0.35, 0.1]) {
        const T = Tmin + f * (Tmax - Tmin);
        const { at, byConstituent, byPhase, none } = drawn(l, T, X0);
        expect(none).toBeLessThan(1e-9);
        for (const c of at) {
          expect(Math.abs((byConstituent.get(c.constituent.id) ?? 0) - c.total)).toBeLessThan(0.02);
        }
        const phases = new Map<number, number>();
        for (const c of at) {
          for (const q of c.phases) phases.set(q.id, (phases.get(q.id) ?? 0) + q.f);
        }
        for (const [id, amount] of phases) {
          expect(Math.abs((byPhase.get(id) ?? 0) - amount)).toBeLessThan(0.02);
        }
      }
    },
  );

  it("(h) at X₀ = 0.3: primary α grains at the cores, then the eutectic's lamellae of α and β", () => {
    const p = preset("h");
    const { l } = ledgerOf(p, 0.3);
    const micro = layoutMicro(l, constituentsAt(l, 600), 0.3, 240);
    // The primary α at the cores, its β precipitates over it, then the colony outside.
    expect(micro.pieces.map((q) => q.kind)).toEqual(["primary", "precipitates", "colony"]);
    const [primary, dots, colony] = micro.pieces as [Piece, Piece, Piece];
    expect(primary.region.k0).toBe(0);
    expect(colony.region.k0).toBe(primary.region.k1);
    expect(colony.region.k1).toBe(1);
    expect(colony.phases).toHaveLength(2);
    expect(dots.region.family.shapes.every((d) => d.poly === null)).toBe(true);
  });
});

describe("the grains", () => {
  it("are 12 seeds fixed by X₀, the same at every T", () => {
    expect(seedsOf(0.3)).toHaveLength(12);
    expect(seedsOf(0.3)).toEqual(seedsOf(0.3));
    expect(seedsOf(0.3)).not.toEqual(seedsOf(0.31));
    const p = preset("h");
    const { l } = ledgerOf(p, 0.3);
    const cells = (T: number) =>
      layoutMicro(l, constituentsAt(l, T), 0.3, 240)
        .pieces.find((q) => q.kind === "primary")!
        .region.family.shapes.map((s) => [s.cx, s.cy, s.poly, s.angle]);
    expect(cells(600)).toEqual(cells(400));
    expect(cells(600)).toEqual(cellsOf(0.3).shapes.map((s) => [s.cx, s.cy, s.poly, s.angle]));
  });

  it("tile the square", () => {
    const area = cellsOf(0.42).shapes.reduce((a, s) => {
      const poly = s.poly!;
      let twice = 0;
      poly.forEach(([x, y], i) => {
        const [u, v] = poly[(i + 1) % poly.length]!;
        twice += x * v - u * y;
      });
      return a + Math.abs(twice) / 2;
    }, 0);
    expect(area).toBeCloseTo(1, 9);
  });

  it("keep the precipitates where they were as their amount grows", () => {
    const p = preset("h");
    const { l } = ledgerOf(p, 0.3);
    const dots = (T: number) =>
      layoutMicro(l, constituentsAt(l, T), 0.3, 240)
        .pieces.filter((q) => q.kind === "precipitates")
        .flatMap((q) => q.region.family.shapes.map((s) => `${s.cx.toFixed(6)},${s.cy.toFixed(6)}`));
    const upper = dots(560);
    const lower = new Set(dots(400));
    expect(upper.length).toBeGreaterThan(0);
    expect(lower.size).toBeGreaterThan(upper.length);
    const kept = upper.filter((d) => lower.has(d)).length;
    expect(kept / upper.length).toBeGreaterThan(0.8);
  });
});

describe("the key", () => {
  it("names (h)'s constituents at X₀ = 0.3 below the eutectic, in the order they formed", () => {
    const p = preset("h");
    const { l, rules } = ledgerOf(p, 0.3);
    const items = keyOf(l, constituentsAt(l, 600), rules);
    expect(items.map((i) => i.text)).toEqual(["primary α", "eutectic (α + β)", "β precipitates"]);
    expect(items.reduce((a, i) => a + i.percent, 0)).toBe(100);
    expect(items[1]!.tints).toEqual(["alpha", "beta"]);
    expect(keyLine(items[0]!)).toMatch(/^primary α \d+\u00a0%$/);
  });

  it("reads liquid alone at the top, and a trace as < 1 %", () => {
    const p = preset("h");
    const { l, rules } = ledgerOf(p, 0.3);
    expect(keyOf(l, constituentsAt(l, 1400), rules).map(keyLine)).toEqual(["liquid 100\u00a0%"]);
    expect(keyLine({ text: "β precipitates", tints: ["beta"], share: 0.001, percent: 0 })).toBe(
      "β precipitates <\u00a01\u00a0%",
    );
  });

  it("keeps L₂'s darker teal after the monotectic has used up L₁ and its droplets became the matrix", () => {
    const p = preset("e");
    const { l, rules } = ledgerOf(p, 0.5);
    const items = keyOf(l, constituentsAt(l, 900), rules);
    expect(items.some((i) => i.text.endsWith("droplets"))).toBe(false);
    expect(items.find((i) => i.text === "liquid")!.tints).toEqual(["l2"]);
    expect(tintsOf(l, rules).size).toBe(l.phases.length);
  });

  it("tints the matrix and its droplets apart on either side of the liquid gap's X_c", () => {
    const p = preset("e");
    for (const X0 of [0.43, 0.585]) {
      const { l, rules } = ledgerOf(p, X0);
      const items = keyOf(l, constituentsAt(l, 1150), rules);
      expect(items).toHaveLength(2);
      expect(new Set(items.flatMap((i) => i.tints))).toEqual(new Set(["l1", "l2"]));
    }
  });

  it("names what the swap drew the other way round as drawn", () => {
    const named = (id: PresetId, X0: number, T: number) => {
      const { l, rules } = ledgerOf(preset(id), X0);
      const at = constituentsAt(l, T);
      const items = keyOf(l, at, rules, layoutMicro(l, at, X0, 240).swapped);
      return items.map((i) => i.text);
    };
    // Below 60 %, precipitates in their grains; above, the grains as particles in a matrix.
    expect(named("c7", 0.46, 680)).toEqual(["primary α", "AB precipitates"]);
    expect(named("c7", 0.46, 660)).toEqual(["α particles", "AB matrix"]);
    // A syntectic's droplets, their liquid gone, fill the cells inside their rims.
    expect(named("k", 0.58, 1360)).toEqual(["L₂", "L₁ droplets"]);
    expect(named("k", 0.58, 1345)).toEqual(["liquid", "α rim"]);
  });

  it("rounds shares to whole percentages that add up to 100", () => {
    expect(percentsOf([1 / 3, 1 / 3, 1 / 3])).toEqual([34, 33, 33]);
    expect(percentsOf([0.424, 0.576])).toEqual([42, 58]);
    expect(percentsOf([0.004, 0.996])).toEqual([0, 100]);
  });
});

describe("mixtureNames", () => {
  it("names two of one phase as their tie line's ends, any other phase on its own", () => {
    const rules = { solid: "alphaBeta" as const, compound: null };
    expect(
      mixtureNames(rules, [
        { phase: "S", X: 0.9 },
        { phase: "S", X: 0.1 },
        { phase: "L", X: 0.3 },
      ]),
    ).toEqual(["β", "α", "L"]);
    expect(
      mixtureNames(rules, [
        { phase: "L", X: 0.2 },
        { phase: "L", X: 0.8 },
      ]),
    ).toEqual(["L₁", "L₂"]);
    expect(mixtureNames(rules, [{ phase: "S", X: 0.7 }])).toEqual(["β"]);
  });
});

describe("coolingSizes", () => {
  it("puts the panels beside the diagram where all three fit at the diagram's plot width", () => {
    const wide = coolingSizes(1248, 601, 200);
    expect(wide.layout).toBe("wide");
    expect(wide.box).toBe(601);
    expect(wide.curve.ownAxis).toBe(false);
    expect(wide.curve.height).toBe(269);
    expect(wide.curve.width).toBe(269);
    expect(wide.micro.side).toBe(269);
  });

  it("grows the diagram there until the row is full, the window's height or 888 px", () => {
    // 629 + 8 + 12 + 283 + 16 + 8 + 283 + 8 = 1247 px of the row's 1248.
    const grown = coolingSizes(1248, 601);
    expect(grown.box).toBe(629);
    expect(grown.curve.width).toBe(283);
    expect(grown.micro.side).toBe(283);
    expect(coolingSizes(1248, 601, 275).box).toBe(613);
    expect(coolingSizes(2400, 601).box).toBe(888);
  });

  it("splits the slice panel's box where they do not, and stacks them under 320 px", () => {
    const split = coolingSizes(1248, 841);
    expect(split.layout).toBe("split");
    expect(split.curve.ownAxis).toBe(true);
    expect(split.micro.side).toBe(360);
    // The curve fills the box up to the square, which ends 13 px from its right, as the diagram.
    expect(50 + split.curve.width + 16 + 8 + split.micro.side + 13).toBe(841);
    // On a phone the square is narrower than the plot is high, and the curve as tall as it.
    const phone = coolingSizes(358, 600);
    expect(phone.layout).toBe("split");
    expect(phone.micro.side).toBe(158);
    expect(phone.curve.height).toBe(phone.micro.side);
    const stacked = coolingSizes(248, 600);
    expect(stacked.layout).toBe("stacked");
    // Both as wide as the diagram's plot area, 248 − 50 − 13 px.
    expect(stacked.curve.width).toBe(185);
    expect(stacked.micro.side).toBe(185);
  });
});

describe("coolingCuts", () => {
  it("cuts 1 K below each path event and at the window's bottom, once each, T decreasing", () => {
    const window = { Tmin: 300, Tmax: 1500 };
    expect(coolingCuts([1043, 634, 634, 300.5], window)).toEqual([1042, 633, 300]);
  });
});
