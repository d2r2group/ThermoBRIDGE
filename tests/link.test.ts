// The share link (plan §8 row 19, §9 phases 9, 19 and 23): its codec, `openLink`'s handling of
// the modes and `shareUrl`.

import { describe, expect, it, vi } from "vitest";
import { autoWindow } from "../src/physics/autoWindow";
import { compoundPreset, preset, PRESETS } from "../src/physics/presets";
import { alphaPointOf, alphaSystem } from "../src/ui/alphaPoint";
import { markedPointsOf } from "../src/ui/diagram/eventMarkers";
import { linkTolerance, openLink, parseLink, shareUrl, toLink } from "../src/ui/link";
import { Store } from "../src/ui/state";
import { appliedSystem, type SystemSpec } from "../src/ui/systemFile";
import type { SystemPanel } from "../src/ui/systemPanel";
import { compoundOf, ofPreset, typed } from "./systemFixtures";

describe("share link", () => {
  it("round-trips with and without a window and a view", () => {
    const views = [undefined, { cut: 700 }, { cut: 912.5, X0: 0.3 }, { cut: 300, X0: 0 }];
    const systems = [
      typed,
      { ...typed, auto: true, window: autoWindow(typed.params) },
      { ...ofPreset("h"), name: "Custom" },
      { ...ofPreset("k"), name: "Syntectic, mine" },
      ofPreset("m1", { components: { A: "Au", B: "Ni" }, name: "Au–Ni" }),
    ];
    for (const s of systems) {
      for (const view of views) {
        const link = toLink(s, view);
        expect(link).toMatch(/^#[^#;]*(;T,[^#;,]+(;X,[^#;,]+)?)?$/);
        expect(parseLink(link)).toEqual({ ok: true, value: { system: s, view } });
      }
    }
  });

  it("carries a compound of either width after the system, before the view", () => {
    const line = { ...typed, params: { ...typed.params, compound: compoundOf("line") } };
    const range = { ...typed, params: { ...typed.params, compound: compoundOf("range") } };
    expect(toLink(line, { cut: 700 })).toMatch(/,450,1500;C,\.43,-12\.5,2\.25,l;T,700$/);
    expect(toLink(range)).toMatch(/,450,1500;C,\.43,-12\.5,2\.25,-80$/);
    for (const s of [line, range, { ...range, auto: true, window: autoWindow(range.params) }]) {
      for (const view of [undefined, { cut: 700 }, { cut: 700, X0: 0.25 }]) {
        expect(parseLink(toLink(s, view))).toEqual({ ok: true, value: { system: s, view } });
      }
    }
    // A preset with a compound stays its id.
    expect(toLink(ofPreset("c1"), { cut: 700 })).toBe("#c1;T,700");
    expect(toLink(ofPreset("c1", { name: "Mine" }))).toBe(
      "#1,Mine,A,B,800,1200,10,10,0,15,300,1500;C,.5,-6,0,l",
    );
  });

  it("writes numbers in their shortest exact form, without the leading 0", () => {
    expect(toLink(typed)).toBe(
      "#1,Ag%E2%80%93Cu%2C%20mine%20%232%3B%20caf%C3%A9,Ag%2C1,Cu%3B%C3%B1," +
        "1234.93,1357.77,9.15,9.62,-.000123,33.5,450,1500",
    );
    // The view to 4 significant figures.
    expect(toLink(ofPreset("h"), { cut: 700.04, X0: 0.123456 })).toBe("#h;T,700;X,.1235");
  });

  it("gives a preset its id, which parses back to the preset", () => {
    for (const p of PRESETS) {
      expect(toLink(ofPreset(p.id))).toBe(`#${p.id}`);
      expect(parseLink(`#${p.id}`)).toEqual({ ok: true, value: { system: ofPreset(p.id) } });
    }
    expect(toLink(ofPreset("h"), { cut: 700, X0: 0.3 })).toBe("#h;T,700;X,.3");
    expect(parseLink("h;T,700;X,0.3")).toEqual({
      ok: true,
      value: { system: ofPreset("h"), view: { cut: 700, X0: 0.3 } },
    });
    // Another name, other components or an automatic window write the system out.
    expect(toLink(ofPreset("h", { name: "Mine" }))).toBe(
      "#1,Mine,A,B,800,1200,10,10,0,15,300,1500",
    );
    expect(toLink(ofPreset("h", { components: { A: "Ag", B: "B" } }))).toMatch(/^#1,/);
    // The preset's own window counts as the preset, whatever the box says.
    expect(toLink(ofPreset("h", { auto: true }))).toBe("#h");
    const fitted = { auto: true, window: autoWindow(preset("h").params) };
    expect(toLink(ofPreset("h", fitted))).toBe("#1,Eutectic,A,B,800,1200,10,10,0,15");
  });

  it("is short", () => {
    expect(toLink(ofPreset("h"), { cut: 700, X0: 0.3 })).toHaveLength(13);
    const custom = ofPreset("h", { name: "Mine" });
    expect(toLink(custom)).toHaveLength(40);
    expect(toLink({ ...custom, auto: true }, { cut: 700 })).toHaveLength(31 + 6);
  });

  it("opens the α mode with ;A, or ;A,l with the lock ticked, in place of a view", () => {
    const alphaOf = (locked: boolean) => ({ alpha: { locked } });
    // In the α mode the name follows the values, so a preset is its id whatever the name.
    const h = ofPreset("h", { name: "αₗ 0, αₛ +15, Tₘ,B 1200 K" });
    expect(toLink(h, alphaOf(false))).toBe("#h;A");
    expect(toLink(h, alphaOf(true))).toBe("#h;A,l");
    expect(toLink(h)).toBe(
      "#1,%CE%B1%E2%82%97%200%2C%20%CE%B1%E2%82%9B%20%2B15%2C%20T%E2%82%98%2CB%201200%20K,A,B,800,1200,10,10,0,15,300,1500",
    );
    expect(parseLink("#h;A")).toEqual({
      ok: true,
      value: { system: ofPreset("h"), alpha: { locked: false } },
    });
    const custom = ofPreset("h", {
      name: "αₗ +10, αₛ +2.5, Tₘ,B 1005 K",
      params: { ...preset("h").params, alphaL: 10, alphaS: 2.5, TmB: 1005 },
    });
    for (const locked of [true, false]) {
      const link = toLink(custom, alphaOf(locked));
      expect(link).toMatch(locked ? /^#1,.*,300,1500;A,l$/ : /^#1,.*,300,1500;A$/);
      expect(parseLink(link)).toEqual({ ok: true, value: { system: custom, alpha: { locked } } });
    }
    // After a compound, which the α mode drops on entry.
    expect(toLink(ofPreset("c1", { name: "Mine" }), alphaOf(false))).toBe("#c1;A");
    const c1 = ofPreset("c1", { name: "Mine", components: { A: "Cu", B: "B" } });
    expect(toLink(c1, alphaOf(true))).toMatch(/;C,\.5,-6,0,l;A,l$/);
    // (A line's α_γ is not in a link, so only the compound's place is checked here.)
    expect(parseLink(toLink(c1, alphaOf(true)))).toMatchObject({
      ok: true,
      value: { system: { name: "Mine" }, alpha: { locked: true } },
    });
    // A link without it opens in the Δg^M mode, as before.
    expect(parseLink("#h;T,700")).toEqual({
      ok: true,
      value: { system: ofPreset("h"), view: { cut: 700 } },
    });
  });

  it("names the first problem of a malformed fragment", () => {
    const nums = "800,1200,10,10,0,15";
    const cases: [string, string][] = [
      ["", "it is empty"],
      ["#", "it is empty"],
      ["#2,x,A,B," + nums, "version 2 is not supported"],
      ["#z", 'unknown system "z"'],
      ["#toString", 'unknown system "toString"'],
      ["#i", 'unknown system "i"'],
      ["#h,1", "the preset id h takes no numbers"],
      ["#1,x,A", "it lacks the name and the component names"],
      ["#1,x,A,B,1,2,3", "it has 3 numbers, not 6 or 8"],
      ["#1,x,A,B," + nums + ",1", "it has 7 numbers, not 6 or 8"],
      ["#1,x,A,B," + nums + ",1,2,3", "it has 9 numbers, not 6 or 8"],
      ["#1,x,A,B," + nums.replace("1200", "Infinity"), "TmB is not a finite number"],
      ["#1,x,A,B," + nums.replace("1200", "1e999"), "TmB is not a finite number"],
      ["#1,x,A,B," + nums.replace("1200", ""), "TmB is not a finite number"],
      ["#1,x,A,B," + nums.replace("1200", "0x10"), "TmB is not a finite number"],
      ["#1,x,A,B,800,1200,10,10,0,15,300,abc", "Tmax is not a finite number"],
      ["#1,%E2%82,A,B," + nums, "a name is not encoded right"],
      ["#1,x,%E2,B," + nums, "a name is not encoded right"],
      ["#h;p,700", "its view is not T,<T*>"],
      ["#h;T", "its view is not T,<T*>"],
      ["#h;X,.3", "its view is not T,<T*>"],
      ["#h;T,abc", "the cut is not a finite number"],
      ["#h;T,700;Y,.3", "its lever rule is not X,<X₀>"],
      ["#h;T,700;X", "its lever rule is not X,<X₀>"],
      ["#h;T,700;X,a", "X₀ is not a finite number"],
      ["#h;T,700;X,1.5", "X₀ is not between 0 and 1"],
      ["#h;T,700;X,-.1", "X₀ is not between 0 and 1"],
      ["#h;T,700;X,.3;T,800", "it has more than two ;"],
      ["#1,x,A,B," + nums + ";C,.5,-6,0,l;T,700;X,.3;T,800", "it has more than three ;"],
      ["#1,x,A,B," + nums + ";C,.5,-6,0", "its compound has 3 values, not 4"],
      ["#1,x,A,B," + nums + ";C,.5,-6,0,l,1", "its compound has 5 values, not 4"],
      ["#1,x,A,B," + nums + ";C,.5,-6,0,r", "its compound's width is not l or a number"],
      ["#1,x,A,B," + nums + ";C,.5,abc,0,l", "dhf is not a finite number"],
      ["#c1;C,.5,-6,0,l", "the preset id c1 takes no compound"],
      ["#h;C,.5,-6,0,l;T,700;X,a", "X₀ is not a finite number"],
      ["#h;T,700;A", "it has both a view and the α mode"],
      ["#h;A;T,700", "it has both a view and the α mode"],
      ["#h;T,700;X,.3;A", "it has more than two ;"],
      ["#h;A,f", "its α mode is not A or A,l"],
      ["#h;A,l,1", "its α mode is not A or A,l"],
      ["#h;A,", "its α mode is not A or A,l"],
      ["#h;P,700,.3;C,.5,-6,0,l", "the compound must follow the system"],
      ["#h;T,700;C,.5,-6,0,l", "the compound must follow the system"],
    ];
    for (const [fragment, problem] of cases) {
      expect(parseLink(fragment), fragment).toEqual({ ok: false, problem });
    }
  });
});

describe("the α mode's link with a compound (plan §9 phase 19)", () => {
  /** What Share writes in the α mode, and the α mode's position once the link has opened. */
  const roundTrip = (store: Store, locked: boolean) => {
    const link = toLink(appliedSystem(store.state), { alpha: { locked } });
    const parsed = parseLink(link);
    if (!parsed.ok) throw new Error(parsed.problem);
    expect(parsed.value.alpha).toEqual({ locked });
    const opened = new Store(parsed.value.system, parsed.value.system.components);
    opened.setMode("alpha");
    return { link, point: alphaPointOf(opened.state.params) };
  };
  const entered = (system: SystemSpec | (typeof PRESETS)[number]) => {
    const store = new Store(system);
    store.setMode("alpha");
    return store;
  };

  it("gives c1 and c8 their ids, and opens them with the compound kept", () => {
    for (const [id, locked] of [
      ["c1", false],
      ["c8", true],
    ] as const) {
      const store = entered(compoundPreset(id));
      const { link, point } = roundTrip(store, locked);
      expect(link).toBe(locked ? `#${id};A,l` : `#${id};A`);
      expect(point).toEqual(alphaPointOf(store.state.params));
      expect(point.compound).not.toBeNull();
    }
  });

  it("round-trips a custom compound at X_c = 1/3 exactly, named A₂B", () => {
    const store = entered(preset("h"));
    store.setSystem(
      alphaSystem({
        alphaS: 10,
        alphaL: -5,
        TmB: 1305,
        compound: { Xc: 1 / 3, dhf: -7.5, dsf: 1 },
      }),
    );
    expect(store.state.name).toBe("αₗ −5, αₛ +10, Tₘ,B 1305 K, A₂B");
    const { link, point } = roundTrip(store, false);
    expect(link).toMatch(/;C,[^;]*,l;A$/);
    expect(point.compound).toEqual({ Xc: 1 / 3, dhf: -7.5, dsf: 1 });
    expect(point).toEqual(alphaPointOf(store.state.params));
  });
});

/** A Parameters panel that applies a system as Import does, or fails as one that is not valid. */
function fakePanel(store: Store, valid = true) {
  const log: string[] = [];
  const panel: SystemPanel = {
    open: () => log.push("open"),
    importSystem: ({ name, components, params, window, auto }) => {
      log.push(`import in ${store.state.mode}`);
      if (valid) store.setSystem({ params, window }, { name, components, auto, resetCut: true });
      return valid;
    },
    warn: (text) => log.push(`warn: ${text}`),
  };
  return { panel, log };
}

describe("openLink", () => {
  it("rounds T to 4 figures, half a last digit being 0.05 K below 1000 K and 0.5 K from there", () => {
    expect(linkTolerance(634.2)).toBeCloseTo(0.05, 12);
    expect(linkTolerance(999.9)).toBeCloseTo(0.05, 12);
    expect(linkTolerance(1000)).toBeCloseTo(0.5, 12);
    expect(linkTolerance(1694)).toBeCloseTo(0.5, 12);
  });

  it.each(["h", "c8"] as const)(
    "%s: a link's cut at each marked point opens on it exactly (B13)",
    (id) => {
      const store = new Store(preset(id));
      const { panel } = fakePanel(store);
      const points = markedPointsOf(store.state.diagram.scan.events);
      if (id === "c8") expect(points.some((e) => e.T > 1000)).toBe(true);
      for (const e of points) {
        openLink(toLink(ofPreset(id), { cut: e.T }), panel, store);
        expect(store.state.cut).toBe(e.T);
      }
    },
  );

  it.each([
    ["h", 0.3],
    ["c8", 0.6],
  ] as const)("%s: a link's cooling point at each path event opens on it (B13)", (id, X0) => {
    const store = new Store(preset(id));
    const { panel } = fakePanel(store);
    store.setX0(X0);
    store.setMode("cool");
    const events = store.state.cool.path!.path.events;
    if (id === "c8") expect(events.some((e) => e.T > 1000)).toBe(true);
    for (const e of events) {
      store.setCoolTime(store.state.cool.path!.curve.duration / 2);
      openLink(toLink(ofPreset(id), { cool: { T: e.T, X0 } }), panel, store);
      expect(store.state.cut).toBe(e.T);
      // At the arrest's start.
      expect(store.state.cool.time).toBeNull();
    }
  });

  it.each(["h", "p1", "c8"] as const)(
    "%s: a link's X₀ at each invariant's point opens on it, with the same path",
    (id) => {
      const store = new Store(preset(id));
      const { panel } = fakePanel(store);
      const invariants = store.state.diagram.scan.events.filter((e) => e.points.length === 3);
      expect(invariants.length).toBeGreaterThan(0);
      for (const X of invariants.flatMap((e) => e.points.map((p) => p.X))) {
        if (X <= 0 || X >= 1) continue;
        store.setX0(X);
        store.setMode("cool");
        const events = store.state.cool.path!.path.events.map((e) => e.T);
        const last = events.at(-1)!;
        openLink(toLink(ofPreset(id), { cool: { T: last, X0: X } }), panel, store);
        expect(store.state.X0).toBe(X);
        expect(store.state.cool.path!.path.events.map((e) => e.T)).toEqual(events);
        expect(store.state.cut).toBe(last);
      }
    },
  );

  it("leaves a cut just outside half the last digit where the link has it", () => {
    const store = new Store(preset("h"));
    const { panel } = fakePanel(store);
    const Te = store.state.diagram.scan.events.find((e) => e.kind === "eutectic")!.T;
    expect(Te).toBeCloseTo(634.154, 3);
    openLink("#h;T,634.2", panel, store);
    expect(store.state.cut).toBe(Te);
    openLink("#h;T,634.1", panel, store);
    expect(store.state.cut).toBe(634.1);
    openLink("#h;P,634.1,.3", panel, store);
    expect(store.state.cut).toBe(634.1);
  });

  it("keeps the mode and opens Parameters when the link's system does not apply (B19)", () => {
    const store = new Store(preset("h"));
    store.setMode("alpha");
    const failing = fakePanel(store, false);
    openLink("#h;A", failing.panel, store);
    expect(store.state.mode).toBe("alpha");
    expect(failing.log).toEqual([
      "import in dg",
      "warn: The link's system does not apply; the α mode keeps its system.",
      "open",
    ]);
    // A system that fails its checks never leaves the α mode, so the lock stays ticked.
    const locked = new Store(preset("h"));
    locked.setMode("alpha");
    locked.setAlphaLock(true);
    const bad = fakePanel(locked);
    const inverted = ofPreset("h", { name: "Inverted", window: { Tmin: 900, Tmax: 400 } });
    openLink(toLink(inverted, { cut: 700 }), bad.panel, locked);
    expect(locked.state.mode).toBe("alpha");
    expect(locked.state.alpha.lock).toBe(true);
    expect(bad.log).toEqual([
      "warn: The link's system does not apply; the α mode keeps its system.",
      "open",
    ]);
    // The cooling mode, left for a view's Δg^M: back, with the link's issues shown again.
    store.setMode("cool");
    const again = fakePanel(store, false);
    openLink("#h;T,700", again.panel, store);
    expect(store.state.mode).toBe("cool");
    expect(again.log).toEqual(["import in dg", "import in cool", "open"]);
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

describe("openLink's modes", () => {
  /** A store on (h) in `mode`, with the cut and X₀ off their defaults. */
  const storeIn = (mode: "dg" | "alpha" | "cool") => {
    const store = new Store(preset("h"));
    store.setCut(700);
    store.setX0(0.4);
    store.setMode(mode);
    return store;
  };

  it("opens the α mode, with its lock, from either other mode", () => {
    for (const mode of ["dg", "cool"] as const) {
      const store = storeIn(mode);
      const { panel, log } = fakePanel(store);
      openLink("#h;A,l", panel, store);
      expect(store.state.mode).toBe("alpha");
      expect(store.state.alpha.lock).toBe(true);
      expect(log).toEqual(["import in dg"]);
      openLink("#h;A", panel, store);
      expect(store.state.alpha.lock).toBe(false);
    }
  });

  it("opens a view in the Δg^M mode, the lever rule on exactly when it has X₀", () => {
    for (const mode of ["alpha", "cool"] as const) {
      const store = storeIn(mode);
      const { panel } = fakePanel(store);
      openLink("#h;T,750;X,.3", panel, store);
      expect(store.state).toMatchObject({ mode: "dg", cut: 750, X0: 0.3, showLever: true });
      openLink("#h;T,720", panel, store);
      expect(store.state).toMatchObject({ mode: "dg", cut: 720, X0: 0.3, showLever: false });
    }
  });

  it("opens the cooling mode at the link's point, X₀ first", () => {
    for (const mode of ["dg", "alpha", "cool"] as const) {
      const store = storeIn(mode);
      const { panel } = fakePanel(store);
      openLink("#h;P,750,.3", panel, store);
      expect(store.state).toMatchObject({ mode: "cool", cut: 750, X0: 0.3 });
      expect(store.state.cool.path?.X0).toBe(0.3);
    }
  });

  it("applies a bare system in the Δg^M and cooling modes without leaving them", () => {
    for (const mode of ["dg", "cool"] as const) {
      const store = storeIn(mode);
      const { panel, log } = fakePanel(store);
      openLink("#p1", panel, store);
      expect(store.state.mode).toBe(mode);
      expect(store.state.name).toBe("Peritectic");
      expect(log).toEqual([`import in ${mode}`]);
    }
    // The α mode, whose form is locked, applies it in the Δg^M mode.
    const store = storeIn("alpha");
    const { panel, log } = fakePanel(store);
    openLink("#p1", panel, store);
    expect(store.state.mode).toBe("dg");
    expect(log).toEqual(["import in dg"]);
  });

  it("warns of a malformed link and changes nothing", () => {
    const store = storeIn("cool");
    const before = store.state;
    const { panel, log } = fakePanel(store);
    openLink("#h;T,abc", panel, store);
    expect(log).toEqual(["warn: Not a ThermoBRIDGE link: the cut is not a finite number."]);
    expect(store.state).toBe(before);
  });
});

describe("shareUrl", () => {
  const page = "https://example.org/thermobridge/";
  const urlOf = (store: Store) => {
    vi.stubGlobal("location", { href: `${page}#old;T,1` });
    try {
      return shareUrl(store.state);
    } finally {
      vi.unstubAllGlobals();
    }
  };

  it("writes the page, its system, then each mode's tail", () => {
    const store = new Store(preset("h"));
    store.setCut(700);
    store.setX0(0.3);
    expect(urlOf(store)).toBe(`${page}#h;T,700`);
    store.setShowLever(true);
    expect(urlOf(store)).toBe(`${page}#h;T,700;X,.3`);
    store.setMode("cool");
    expect(urlOf(store)).toBe(`${page}#h;P,700,.3`);
    store.setMode("alpha");
    expect(urlOf(store)).toBe(`${page}#h;A`);
    store.setAlphaLock(true);
    expect(urlOf(store)).toBe(`${page}#h;A,l`);
  });

  it("writes a system that is no preset out in full", () => {
    const store = new Store(typed, typed.components);
    store.setSystem(typed, { name: typed.name, components: typed.components });
    store.setCut(700);
    expect(urlOf(store)).toBe(page + toLink(typed, { cut: 700 }));
  });
});
