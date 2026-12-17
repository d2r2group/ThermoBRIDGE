// Shared systems for the file's and the link's tests (systemFile.test.ts, link.test.ts).

import { preset, type PresetId } from "../src/physics/presets";
import { DEFAULT_COMPONENTS } from "../src/physics/diagram";
import type { SystemSpec } from "../src/ui/systemFile";

export const ofPreset = (id: PresetId, extra: Partial<SystemSpec> = {}): SystemSpec => {
  const p = preset(id);
  return {
    name: p.label,
    components: DEFAULT_COMPONENTS,
    params: p.params,
    window: p.window,
    auto: false,
    ...extra,
  };
};

/** A custom system with a typed window, numbers that need all their digits, and odd names. */
export const typed: SystemSpec = {
  name: "Ag–Cu, mine #2; café",
  components: { A: "Ag,1", B: "Cu;ñ" },
  params: { TmA: 1234.93, TmB: 1357.77, dsA: 9.15, dsB: 9.62, alphaL: -0.000123, alphaS: 33.5 },
  window: { Tmin: 450, Tmax: 1500 },
  auto: false,
};

/** A compound with numbers that need all their digits, of either width. */
export const compoundOf = (width: "line" | "range") => ({
  Xc: 0.43,
  dhf: -12.5,
  dsf: 2.25,
  width,
  alphaG: width === "range" ? -80 : -150,
});
