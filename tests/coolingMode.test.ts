// The cooling mode's page (plan §9 phase 23): the mode toggle's third segment, the six switches
// between the modes and `viewState`, the cooling path the store derives, the cooling point's keys
// and Play's time, the logo's steps through the path events, the curve's marks and the link.

import { describe, expect, it } from "vitest";
import { timeAt } from "../src/physics/enthalpy";
import { compoundPreset, preset } from "../src/physics/presets";
import { alphaSystem } from "../src/ui/alphaPoint";
import { greyIn } from "../src/ui/buttons";
import { arrestText, curveMarks, drawnCurve } from "../src/ui/coolingCurve";
import { coolingAfterKey } from "../src/ui/diagram/pathLayer";
import { leverShown } from "../src/ui/leverText";
import { coolingSnapTitle, pathEventText } from "../src/ui/logo";
import { MODE_INFO, MODES, NOT_IN_ALPHA } from "../src/ui/modes";
import { DEFAULT_X0, nextPathEvent, Store, type State } from "../src/ui/state";
import { appliedSystem, parseLink, toLink } from "../src/ui/systemFile";

/** A store on (h) with the cut and X₀ moved off their defaults. */
function movedStore(): Store {
  const store = new Store(preset("h"));
  store.setCut(700);
  store.setX0(0.3172);
  return store;
}

/** The state without its mode and the cooling mode's parts, which a switch changes. */
function settled(state: Readonly<State>) {
  const rest: Partial<State> = { ...state };
  delete rest.mode;
  delete rest.cooling;
  delete rest.coolTime;
  return rest;
}

describe("the mode toggle", () => {
  it("has three segments: Δg^M, α and T(t), read Cooling", () => {
    expect(MODES.map((m) => [m.mode, m.name])).toEqual([
      ["dg", "Delta g M"],
      ["alpha", "Alpha"],
      ["cool", "Cooling"],
    ]);
    expect(MODES[2]!.html).toBe("<i>T</i>(<i>t</i>)");
    expect(MODES[2]!.title).toBe(
      "Follow one composition as it cools, with its cooling curve and microstructure",
    );
  });
});

describe("switching modes (plan §9 phase 23's table)", () => {
  it("Δg^M → cooling changes only the mode, and derives the path", () => {
    const store = movedStore();
    const before = store.state;
    expect(before.cooling).toBeNull();
    store.setMode("cool");
    expect(store.state.mode).toBe("cool");
    expect(settled(store.state)).toEqual(settled(before));
    expect(store.state.cut).toBe(700);
    expect(store.state.X0).toBe(0.3172);
    expect(store.state.cooling?.X0).toBe(0.3172);
    expect(store.state.cooling?.diagram).toBe(before.diagram);
  });

  it("cooling → Δg^M changes only the mode, and drops the path", () => {
    const store = movedStore();
    store.setMode("cool");
    const before = store.state;
    store.setMode("dg");
    expect(store.state.mode).toBe("dg");
    expect(settled(store.state)).toEqual(settled(before));
    expect(store.state.cooling).toBeNull();
  });

  it("Δg^M → α → Δg^M brings the Δg^M state back, as before", () => {
    const store = movedStore();
    store.setShowLever(true);
    const before = store.state;
    store.setMode("alpha");
    expect(store.state.showLever).toBe(false);
    store.setMode("dg");
    expect(store.state).toEqual(before);
  });

  it("cooling → α → cooling brings the cooling state back, unmoved", () => {
    const store = movedStore();
    store.setMode("cool");
    const before = store.state;
    store.setMode("alpha");
    expect(store.state.mode).toBe("alpha");
    expect(store.state.cooling).toBeNull();
    store.setMode("cool");
    expect(settled(store.state)).toEqual(settled(before));
    expect(store.state.mode).toBe("cool");
    expect(store.state.cooling?.path.events.map((e) => e.kind)).toEqual(
      before.cooling?.path.events.map((e) => e.kind),
    );
  });

  it("cooling → α → Δg^M comes back to the cooling state's system in the Δg^M mode", () => {
    const store = movedStore();
    store.setMode("cool");
    store.setMode("alpha");
    store.setMode("dg");
    expect(store.state.mode).toBe("dg");
    expect(store.state.cut).toBe(700);
    expect(store.state.X0).toBe(0.3172);
    expect(store.state.cooling).toBeNull();
  });

  it("α → cooling puts T at the window's top once the system has changed, and keeps X₀", () => {
    const store = movedStore();
    store.setMode("alpha");
    const moved = alphaSystem({ alphaS: 15, alphaL: 10, TmB: 1200, compound: null });
    store.setSystem(moved);
    store.setMode("cool");
    expect(store.state.mode).toBe("cool");
    expect(store.state.cut).toBe(store.state.window.Tmax);
    expect(store.state.X0).toBe(0.3172);
    expect(store.state.cooling?.path.Ttop).toBe(store.state.window.Tmax);
  });

  it("gives with viewState what each switch would give, without switching", () => {
    const store = movedStore();
    expect(store.viewState("dg")).toBe(store.state);
    const cool = store.viewState("cool");
    expect(store.state.mode).toBe("dg");
    store.setMode("cool");
    expect(settled(cool)).toEqual(settled(store.state));
    expect(cool.cooling?.path.events).toEqual(store.state.cooling?.path.events);
    expect(store.viewState("cool")).toBe(store.state);
    const dg = store.viewState("dg");
    expect(dg.mode).toBe("dg");
    expect(dg.cooling).toBeNull();

    // From the α mode, at a moved system: the same state for both but the mode and the cut.
    store.setMode("alpha");
    store.setSystem(alphaSystem({ alphaS: 15, alphaL: 10, TmB: 1200, compound: null }));
    const before = store.state;
    const [toDg, toCool] = [store.viewState("dg"), store.viewState("cool")];
    expect(store.state).toBe(before);
    expect(toDg.cut).toBe(0.5 * (toDg.window.Tmin + toDg.window.Tmax));
    expect(toCool.cut).toBe(toCool.window.Tmax);
    expect(toCool.cooling).not.toBeNull();
    store.setMode("cool");
    expect(settled(store.state)).toEqual(settled(toCool));
  });
});

describe("the cooling path in the store", () => {
  it("is derived once per change of system or X₀, not for a move of T", () => {
    const store = new Store(preset("h"));
    store.setMode("cool");
    const first = store.state.cooling;
    expect(first).not.toBeNull();
    store.setCut(600);
    expect(store.state.cooling).toBe(first);
    store.cycleLabels();
    expect(store.state.cooling).toBe(first);
    store.setX0(0.2);
    expect(store.state.cooling).not.toBe(first);
    expect(store.state.cooling?.X0).toBe(0.2);
    const second = store.state.cooling;
    store.applyPreset("k");
    expect(store.state.cooling).not.toBe(second);
    expect(store.state.cooling?.path.Ttop).toBe(preset("k").window.Tmax);
  });

  it("puts T at the window's top for a new system, a preset or applied, and keeps X₀", () => {
    const store = new Store(preset("h"));
    store.setX0(0.3);
    store.setMode("cool");
    store.setCut(600);
    store.applyPreset("p1");
    expect(store.state.cut).toBe(preset("p1").window.Tmax);
    store.setCut(600);
    store.setSystem(preset("h"), { resetCut: false });
    expect(store.state.cut).toBe(preset("h").window.Tmax);
    expect(store.state.X0).toBe(0.3);
  });

  it("keeps the Lever toggle out of the cooling mode, which always shows the tie line", () => {
    const store = new Store(preset("h"));
    store.setMode("cool");
    expect(leverShown(store.state)).toBe(true);
    store.setShowLever(true);
    expect(store.state.showLever).toBe(false);
    store.setMode("dg");
    expect(leverShown(store.state)).toBe(false);
    store.setShowLever(true);
    expect(leverShown(store.state)).toBe(true);
    store.setMode("alpha");
    expect(leverShown(store.state)).toBe(false);
  });

  it("opens c1 at X₀ = X_c, with one arrest at the compound's melting point", () => {
    const store = new Store(compoundPreset("c1"));
    expect(store.state.X0).toBe(DEFAULT_X0);
    expect(compoundPreset("c1").params.compound?.Xc).toBe(DEFAULT_X0);
    store.setMode("cool");
    const cooling = store.state.cooling!;
    // A congruently melting line compound is the diagram's maximum.
    expect(cooling.path.events.map((e) => e.kind)).toEqual(["maximum"]);
    expect(cooling.curve.arrests).toHaveLength(1);
    expect(cooling.curve.arrests[0]!.T).toBe(cooling.path.events[0]!.T);
  });
});

describe("X₀ next to a pure end (B11)", () => {
  it("keeps the typed X₀ in the store and solves the path on 0", () => {
    const store = new Store(preset("h"));
    store.setMode("cool");
    store.setX0(1e-9);
    expect(store.state.X0).toBe(1e-9);
    expect(store.state.cooling).not.toBeNull();
    expect(store.state.cooling!.X0).toBe(1e-9);
    expect(store.state.cooling!.path.X0).toBe(0);
  });
});

describe("Play's time (setCoolTime)", () => {
  it("holds T at an arrest's T while its time passes, and setCut clears it", () => {
    const store = new Store(preset("h"));
    store.setX0(0.3);
    store.setMode("cool");
    const { curve } = store.state.cooling!;
    const arrest = curve.arrests[0]!;
    const mid = 0.5 * (arrest.t0 + arrest.t1);
    store.setCoolTime(mid);
    expect(store.state.cut).toBeCloseTo(arrest.T, 9);
    expect(store.state.coolTime).toBe(mid);
    store.setCoolTime(curve.duration * 2);
    expect(store.state.coolTime).toBe(curve.duration);
    expect(store.state.cut).toBe(store.state.window.Tmin);
    store.setCut(store.state.cut);
    expect(store.state.coolTime).toBeNull();
    store.setCoolTime(mid);
    store.setX0(0.31);
    expect(store.state.coolTime).toBe(mid);
    store.setCut(800);
    expect(store.state.coolTime).toBeNull();
  });

  it("does nothing outside the cooling mode", () => {
    const store = new Store(preset("h"));
    store.setCoolTime(1);
    expect(store.state.coolTime).toBeNull();
    expect(store.state.cut).toBe(900);
  });
});

describe("the logo in the cooling mode", () => {
  it("steps the cooling point down through the path events, then back to the top", () => {
    const store = new Store(preset("h"));
    store.setX0(0.3);
    store.setMode("cool");
    store.setCut(store.state.window.Tmax);
    const events = store.state.cooling!.path.events;
    expect(events.map((e) => e.kind)).toEqual(["liquidus", "eutectic"]);
    const seen: number[] = [];
    for (let k = 0; k < events.length + 1; k++) {
      store.snapToInvariant();
      seen.push(store.state.cut);
    }
    expect(seen).toEqual([...events.map((e) => e.T), store.state.window.Tmax]);
  });

  it("names where it goes", () => {
    const store = new Store(preset("h"));
    store.setX0(0.3);
    store.setMode("cool");
    const { cooling, window } = store.state;
    expect(coolingSnapTitle(cooling, window.Tmax)).toMatch(
      /^Move the cooling point to the liquidus, \d+ K$/,
    );
    expect(coolingSnapTitle(cooling, window.Tmin)).toBe(
      "Move the cooling point back to the top of the window",
    );
    expect(nextPathEvent(cooling, window.Tmin)).toBeNull();
    expect(pathEventText(cooling!.path.events[1]!)).toBe("Eutectic, 634 K");
  });
});

describe("the cooling point's keys", () => {
  const window = { Tmin: 300, Tmax: 1500 };
  it("step T with ↑↓ and Page Up/Down, go to the top with Home and the bottom with End", () => {
    expect(coolingAfterKey("ArrowUp", 700, window)).toBe(710);
    expect(coolingAfterKey("ArrowDown", 700, window)).toBe(690);
    expect(coolingAfterKey("PageUp", 700, window)).toBe(800);
    expect(coolingAfterKey("PageDown", 700, window)).toBe(600);
    expect(coolingAfterKey("Home", 700, window)).toBe(1500);
    expect(coolingAfterKey("End", 700, window)).toBe(300);
  });

  it("ignore ←→, which would move X₀", () => {
    expect(coolingAfterKey("ArrowLeft", 700, window)).toBeNull();
    expect(coolingAfterKey("ArrowRight", 700, window)).toBeNull();
    expect(coolingAfterKey("a", 700, window)).toBeNull();
  });
});

describe("the cooling curve's marks", () => {
  const store = new Store(preset("h"));
  store.setX0(0.3);
  store.setMode("cool");
  const { path, curve } = store.state.cooling!;
  const [liquidus, eutectic] = path.events as [(typeof path.events)[0], (typeof path.events)[0]];

  it("marks the events reached: the liquidus by its T, an arrest by its start and end", () => {
    expect(curveMarks(path.events, curve, store.state.window.Tmax)).toEqual([]);
    const marks = curveMarks(path.events, curve, 400);
    expect(marks.map((m) => m.text)).toEqual([pathEventText(liquidus), "Eutectic arrest, 634 K"]);
    expect(marks[0]!.t).toBeCloseTo(timeAt(curve, liquidus.T), 12);
    expect(marks[0]!.t1).toBeNull();
    expect(marks[1]!.t).toBe(curve.arrests[0]!.t0);
    expect(marks[1]!.t1).toBe(curve.arrests[0]!.t1);
    expect(curveMarks(path.events, curve, eutectic.T)).toHaveLength(2);
    expect(arrestText(eutectic)).toBe("Eutectic arrest, 634 K");
  });

  it("draws the curve from the top down to the point, and nothing after it", () => {
    const top = drawnCurve(curve, 0, store.state.window.Tmax);
    expect(top[0]).toEqual([0, store.state.window.Tmax]);
    // At the arrest's T before it has run: up to its start.
    const t0 = curve.arrests[0]!.t0;
    const atStart = drawnCurve(curve, t0, eutectic.T);
    expect(atStart.at(-1)).toEqual([t0, eutectic.T]);
    expect(atStart.every(([t]) => t <= t0)).toBe(true);
    // Halfway through it: along the flat.
    const mid = 0.5 * (t0 + curve.arrests[0]!.t1);
    const halfway = drawnCurve(curve, mid, eutectic.T);
    expect(halfway.at(-1)).toEqual([mid, eutectic.T]);
    expect(halfway.at(-2)![0]).toBeLessThanOrEqual(t0 + 1e-12);
    // At the bottom: the whole curve.
    const all = drawnCurve(curve, curve.duration, store.state.window.Tmin);
    expect(all.length).toBe(curve.points.length + 1);
  });
});

describe("Lever and the System menu greyed out by mode", () => {
  /** A stand-in for a button and its box; greyIn sets only these properties. */
  const fake = () => ({ disabled: false, title: "" }) as unknown as HTMLButtonElement;
  it("greys Lever in the α and cooling modes, each with its own tooltip", () => {
    const expected = [
      ["dg", false, "Lever's title", ""],
      ["alpha", true, "", NOT_IN_ALPHA],
      ["cool", true, "", "The tie line is always shown here"],
    ] as const;
    for (const [mode, disabled, title, boxTitle] of expected) {
      const [button, box] = [fake(), fake() as unknown as HTMLElement];
      greyIn(button, box, "Lever's title", MODE_INFO[mode].greyed.lever);
      expect([button.disabled, button.title, box.title], mode).toEqual([disabled, title, boxTitle]);
    }
  });
});

describe("the cooling mode's link (plan §9 phase 23)", () => {
  const h = () => appliedSystem(new Store(preset("h")).state);

  it("writes ;P,<T>,<X₀> after the system and reads it back", () => {
    expect(toLink(h(), { cool: { T: 700, X0: 0.3 } })).toBe("#h;P,700,.3");
    expect(toLink(h(), { cool: { T: 700.04, X0: 0.31726 } })).toBe("#h;P,700,.3173");
    expect(parseLink("#h;P,700,.3")).toEqual({
      ok: true,
      value: { system: h(), cool: { T: 700, X0: 0.3 } },
    });
  });

  it("goes after a compound's ;C", () => {
    const store = new Store(compoundPreset("c1"));
    store.setSystem(compoundPreset("c1"), { name: "Mine" });
    const system = appliedSystem(store.state);
    const link = toLink(system, { cool: { T: 900, X0: 0.5 } });
    expect(link).toMatch(/;C,\.5,-6,0,l;P,900,\.5$/);
    const parsed = parseLink(link);
    if (!parsed.ok) throw new Error(parsed.problem);
    expect(parsed.value.cool).toEqual({ T: 900, X0: 0.5 });
    expect(parsed.value.system.params.compound?.width).toBe("line");
    expect(toLink(parsed.value.system, { cool: { T: 900, X0: 0.5 } })).toBe(link);
  });

  it("keeps the old links as they were", () => {
    expect(toLink(h(), { cut: 700, X0: 0.3 })).toBe("#h;T,700;X,.3");
    expect(toLink(h(), { alpha: { locked: true } })).toBe("#h;A,l");
    expect(parseLink("#h;T,700")).toEqual({ ok: true, value: { system: h(), view: { cut: 700 } } });
  });

  it("names each problem", () => {
    const cases: [string, string][] = [
      ["#h;P", "its cooling mode is not P,<T>,<X₀>"],
      ["#h;P,700", "its cooling mode is not P,<T>,<X₀>"],
      ["#h;P,700,.3,1", "its cooling mode is not P,<T>,<X₀>"],
      ["#h;P,abc,.3", "the cooling point's T is not a finite number"],
      ["#h;P,700,x", "X₀ is not a finite number"],
      ["#h;P,700,1.5", "X₀ is not between 0 and 1"],
      ["#h;P,700,-.1", "X₀ is not between 0 and 1"],
      ["#h;T,700;P,700,.3", "it has both a view and the cooling mode"],
      ["#h;P,700,.3;T,700", "it has both a view and the cooling mode"],
      ["#h;A;P,700,.3", "it has both the α mode and the cooling mode"],
      ["#h;P,700,.3;A,l", "it has both the α mode and the cooling mode"],
      ["#h;C,.5,-6,0,l;P,700,.3", "the preset id h takes no compound"],
    ];
    for (const [fragment, problem] of cases) {
      expect(parseLink(fragment), fragment).toEqual({ ok: false, problem });
    }
  });
});

describe("MODE_INFO (plan §13.2 CR5)", () => {
  it("draws the slice panel and offers the Lever toggle in the Δg^M mode only", () => {
    expect(MODES.map(({ mode, hasSlice, lever }) => [mode, hasSlice, lever])).toEqual([
      ["dg", true, "toggle"],
      ["alpha", false, "never"],
      ["cool", false, "always"],
    ]);
  });

  it("locks the Parameters form and greys the System menu in the α mode only", () => {
    expect(MODES.filter((m) => m.ownSystem).map((m) => m.mode)).toEqual(["alpha"]);
    expect(MODES.map((m) => m.greyed.system ?? null)).toEqual([null, NOT_IN_ALPHA, null]);
  });

  it("names the diagram and lists the readout's parts by mode", () => {
    expect(MODE_INFO.cool.diagramLabel).toBe("T-X phase diagram with a cooling path");
    expect(MODES.map((m) => m.readout)).toEqual([
      { fields: true, invariants: false },
      { fields: false, invariants: true },
      { fields: true, invariants: true },
    ]);
  });
});
