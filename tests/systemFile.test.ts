import { describe, expect, it } from "vitest";
import { autoWindow } from "../src/physics/autoWindow";
import { preset, PRESETS } from "../src/physics/presets";
import { toLink } from "../src/ui/link";
import { Store } from "../src/ui/state";
import { cleanComponent } from "../src/ui/systemFields";
import { cleanName, fileName, parseSystemFile, toSystemFile } from "../src/ui/systemFile";
import { compoundOf, ofPreset, typed } from "./systemFixtures";

// The system's name and the JSON file (plan §8 rows 17–18, §9 phase 9); the link's tests are in
// link.test.ts.

/** The file of the default eutectic as an object, to break it one key at a time. */
const fileObject = () => JSON.parse(toSystemFile(ofPreset("h")));
const problemOf = (text: string) => {
  const parsed = parseSystemFile(text);
  return parsed.ok ? null : parsed.problem;
};

describe("system name", () => {
  it("trims, cuts to 40 characters, and applies an empty name as Custom", () => {
    const h = ofPreset("h");
    expect(cleanName("  Water  ", h)).toBe("Water");
    expect(cleanName("   ", h)).toBe("Custom");
    expect(cleanName("x".repeat(50), h)).toBe("x".repeat(40));
  });

  it("cuts by code points, so an emoji at the limit stays whole and the link encodes", () => {
    const h = ofPreset("h");
    const name = cleanName("x".repeat(39) + "🧪🧪", h);
    expect(name).toBe("x".repeat(39) + "🧪");
    expect(() => toLink({ ...h, name })).not.toThrow();
    expect(cleanName("🧪".repeat(41), h)).toBe("🧪".repeat(40));
    const components = { A: cleanComponent("x".repeat(11) + "🧪🧪", "A"), B: "B" };
    expect(components.A).toBe("x".repeat(11) + "🧪");
    expect(() => toLink({ ...h, components })).not.toThrow();
  });

  it("keeps a preset's label, in any case, only on that preset, and marks it elsewhere", () => {
    expect(cleanName("Eutectic", ofPreset("h"))).toBe("Eutectic");
    expect(cleanName(" eUTECTIC ", ofPreset("h"))).toBe("Eutectic");
    expect(cleanName("Eutectic", ofPreset("c"))).toBe("Eutectic (custom)");
    expect(cleanName("eutectic", ofPreset("c"))).toBe("eutectic (custom)");
    const edited = { ...ofPreset("h"), params: { ...preset("h").params, alphaS: 16 } };
    expect(cleanName("Eutectic", edited)).toBe("Eutectic (custom)");
    const renamed = { ...ofPreset("h"), components: { A: "Ag", B: "Cu" } };
    expect(cleanName("Eutectic", renamed)).toBe("Eutectic (custom)");
    // A marked name is no preset's label, so it stays as it is, and the mark fits in 40.
    expect(cleanName("Eutectic (custom)", ofPreset("h"))).toBe("Eutectic (custom)");
    for (const p of PRESETS) {
      const marked = cleanName(p.label, edited);
      expect(marked.length, p.id).toBeLessThanOrEqual(40);
      if (p.id === "h") continue;
      // c7's label is too long to take the mark whole, so it is cut to make room.
      if (p.label.length + " (custom)".length <= 40) {
        expect(marked, p.id).toBe(`${p.label} (custom)`);
      } else {
        expect(marked, p.id).toBe(`${p.label.slice(0, 31).trim()} (custom)`);
      }
    }
    expect(cleanName("Congruent compound", ofPreset("c1"))).toBe("Congruent compound");
    expect(cleanName("Congruent compound", ofPreset("h"))).toBe("Congruent compound (custom)");
  });

  it("is the preset's label in the store after a preset, and Custom otherwise", () => {
    const store = new Store(preset("h"));
    expect(store.state.name).toBe("Eutectic");
    store.setSystem(typed, { name: "Mine" });
    expect(store.state.name).toBe("Mine");
    store.applyPreset("p1");
    expect(store.state.name).toBe("Peritectic");
    expect(new Store(typed).state.name).toBe("Custom");
  });
});

describe("system file", () => {
  it("round-trips the name, components, parameters, window and box", () => {
    const auto = { ...typed, auto: true, window: autoWindow(typed.params) };
    for (const s of [...PRESETS.map((p) => ofPreset(p.id)), typed, auto]) {
      expect(parseSystemFile(toSystemFile(s))).toEqual({ ok: true, value: s });
    }
  });

  it("is pretty-printed JSON in the model's units, with a units map", () => {
    const text = toSystemFile(ofPreset("h"));
    expect(text).toContain('\n  "format": "thermobridge-system",\n  "version": 1,');
    expect(JSON.parse(text)).toEqual({
      format: "thermobridge-system",
      version: 1,
      name: "Eutectic",
      components: { A: "A", B: "B" },
      params: { TmA: 800, TmB: 1200, dsA: 10, dsB: 10, alphaL: 0, alphaS: 15 },
      compound: null,
      window: { Tmin: 300, Tmax: 1500 },
      autoWindow: false,
      units: {
        TmA: "K",
        TmB: "K",
        dsA: "J/(mol·K)",
        dsB: "J/(mol·K)",
        alphaL: "kJ/mol",
        alphaS: "kJ/mol",
        Tmin: "K",
        Tmax: "K",
        Xc: "mole fraction of B",
        dhf: "kJ/mol",
        dsf: "J/(mol·K)",
        alphaG: "kJ/mol",
      },
    });
    // A compound as its five values.
    expect(JSON.parse(toSystemFile(ofPreset("c3"))).compound).toEqual({
      Xc: 0.5,
      dhf: -6,
      dsf: 0,
      width: "range",
      alphaG: -150,
    });
  });

  it("round-trips a compound of each width, and reads a file without one as none", () => {
    const line = { ...typed, params: { ...typed.params, compound: compoundOf("line") } };
    const range = { ...typed, params: { ...typed.params, compound: compoundOf("range") } };
    for (const s of [line, range]) {
      expect(parseSystemFile(toSystemFile(s))).toEqual({ ok: true, value: s });
    }
    // An older file, written before the compound, has no `compound` key.
    const file = fileObject();
    delete file.compound;
    expect(parseSystemFile(JSON.stringify(file))).toEqual({ ok: true, value: ofPreset("h") });
    // A line may leave α_γ out, which it ignores.
    const c1 = JSON.parse(toSystemFile(ofPreset("c1")));
    delete c1.compound.alphaG;
    const parsed = parseSystemFile(JSON.stringify(c1));
    expect(parsed.ok && parsed.value.name).toBe("Congruent compound");
  });

  it("ignores unknown keys and does not read units", () => {
    const file = fileObject();
    file.comment = "made by hand";
    file.params.extra = "x";
    file.units = { alphaL: "J/mol" };
    expect(parseSystemFile(JSON.stringify(file))).toEqual({ ok: true, value: ofPreset("h") });
  });

  it("cleans the names as Apply does", () => {
    const file = fileObject();
    file.name = "  Water  ";
    file.components = { A: "  Ag  ", B: "" };
    expect(parseSystemFile(JSON.stringify(file))).toMatchObject({
      value: { name: "Water", components: { A: "Ag", B: "B" } },
    });
    // With other components the eutectic's label is no longer the preset's.
    file.name = "Eutectic";
    expect(parseSystemFile(JSON.stringify(file))).toMatchObject({
      value: { name: "Eutectic (custom)" },
    });
  });

  it("names the first problem of a malformed file", () => {
    expect(problemOf("{ not json")).toBe("it is not JSON");
    expect(problemOf("[1, 2]")).toBe("it is not a JSON object");
    const cases: [(file: ReturnType<typeof fileObject>) => void, string][] = [
      [(f) => (f.format = "pterrain-substance"), 'its format is not "thermobridge-system"'],
      [(f) => (f.version = 2), "version 2 is not supported"],
      [(f) => delete f.version, "version undefined is not supported"],
      [(f) => (f.name = 3), "its name is not a string"],
      [(f) => delete f.components, "components is missing"],
      [(f) => (f.components.A = null), "components.A is not a string"],
      [(f) => delete f.components.B, "components.B is not a string"],
      [(f) => delete f.params, "params is missing"],
      [(f) => delete f.params.dsB, "params.dsB is missing or not a finite number"],
      [(f) => (f.params.alphaL = "0"), "params.alphaL is missing or not a finite number"],
      [(f) => (f.window = [300, 1500]), "window is missing"],
      [(f) => delete f.window.Tmax, "window.Tmax is missing or not a finite number"],
      [(f) => (f.autoWindow = "yes"), "autoWindow is not true or false"],
      [(f) => (f.compound = 3), "compound is not an object or null"],
      [
        (f) => (f.compound = { Xc: 0.5, dhf: -6, dsf: 0 }),
        'compound.width is not "line" or "range"',
      ],
      [
        (f) => (f.compound = { Xc: 0.5, dhf: -6, dsf: 0, width: "lens" }),
        'compound.width is not "line" or "range"',
      ],
      [
        (f) => (f.compound = { Xc: 0.5, dhf: -6, dsf: 0, width: "range" }),
        "compound.alphaG is missing or not a finite number",
      ],
      [
        (f) => (f.compound = { Xc: "0.5", dhf: -6, dsf: 0, width: "line" }),
        "compound.Xc is missing or not a finite number",
      ],
    ];
    for (const [breakIt, problem] of cases) {
      const file = fileObject();
      breakIt(file);
      expect(problemOf(JSON.stringify(file))).toBe(problem);
    }
    // JSON has no Infinity, but a number too large for a double parses as one.
    const huge = toSystemFile(ofPreset("h")).replace('"TmB": 1200', '"TmB": 1e999');
    expect(problemOf(huge)).toBe("params.TmB is missing or not a finite number");
  });

  it("names the download after the system", () => {
    expect(fileName("Peritectic, broad L + β")).toBe("Peritectic_broad_L__β.json");
    expect(fileName("Peritectic and monotectic")).toBe("Peritectic_and_monotectic.json");
    expect(fileName("Ag–Cu (café), α₁!")).toBe("AgCu_cafe_α1.json");
    expect(fileName("my-system_2")).toBe("my-system_2.json");
    expect(fileName("")).toBe("system.json");
    expect(fileName("?!")).toBe("system.json");
  });
});
