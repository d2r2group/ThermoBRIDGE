// Writes the 18 grid systems, the five presets off the grid and the nine compound presets c1–c9
// (src/physics/presets.ts) as JSON on stdout, with what the app computes for each: its events, the phases it finds just
// below and just above each event, and its tie lines at a few temperatures. scripts/crosscheck.py
// reads this and checks it against pycalphad (plan §9 phases 2 and 12). Run from the project directory:
//   node scripts/exportSystems.mjs > systems.json
// With `--system <file.json>`, a system file that Export writes (or a TDB export's ZIP holds), it
// writes that system alone, with its name as its id (§9 phase 20).
// With `--path`, it writes instead each preset's cooling path (§9 phase 22) at three X₀: H_lat at
// points of the path, and the system's database as the app's TDB export writes it.

// @ts-check

import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
/**
 * A module of the app, compiled by Vite; typed by the caller.
 * @param {string} path
 * @returns {Promise<any>}
 */
const load = async (path) =>
  (await runnerImport(path, { root, configFile: false, logLevel: "silent" })).module;

/** @type {typeof import("../src/physics/presets")} */
const { COMPOUND_PRESETS, PANELS, PRESETS } = await load("/src/physics/presets.ts");
/** @type {typeof import("../src/physics/events")} */
const { scan } = await load("/src/physics/events.ts");
/** @type {typeof import("../src/physics/hull")} */
const { sliceHull } = await load("/src/physics/hull.ts");
/** @type {typeof import("../src/physics/gibbs")} */
const { criticalT } = await load("/src/physics/gibbs.ts");
/** @type {typeof import("../src/ui/systemFile")} */
const { parseSystemFile } = await load("/src/ui/systemFile.ts");
/** @type {typeof import("../src/physics/boundaries")} */
const { boundaries } = await load("/src/physics/boundaries.ts");
/** @type {typeof import("../src/physics/path")} */
const { coolingPath } = await load("/src/physics/path.ts");
/** @type {typeof import("../src/physics/enthalpy")} */
const { latentEnthalpy } = await load("/src/physics/enthalpy.ts");
/** @type {typeof import("../src/ui/tdb")} */
const { toTdb } = await load("/src/ui/tdb.ts");

/**
 * The event checks sit this far below and above each event, K: 0.5 K, and 10 K at a critical
 * point, where a gap 0.5 K below T_c is too shallow for pycalphad's sampling (±0.018 wide in X
 * for the liquid of (e)); the same 10 K that the tie-line comparison leaves out.
 */
const DT = 0.5;
const DT_CRITICAL = 10;
/** Temperatures per system for the tie-line comparison. */
const SAMPLES = 8;

/**
 * The phases of the field that holds X at T, e.g. ["S", "S"] in a solid gap.
 * @param {import("../src/physics/gibbs").Params} params
 * @param {number} X
 * @param {number} T
 */
function phasesAt(params, X, T) {
  for (const f of sliceHull(params, T).fields) {
    if (f.kind === "single" && X >= f.X[0] && X <= f.X[1]) return [f.phase];
    if (f.kind === "tie" && X > f.ends[0].X && X < f.ends[1].X) return f.ends.map((e) => e.phase);
  }
  throw new Error(`X = ${X} outside the hull at ${T} K`);
}

/**
 * The composition at which an event is checked: its middle phase, or just inside a pure end.
 * @param {import("../src/physics/events").DiagramEvent} e
 */
function checkX(e) {
  if (e.kind === "melting") return e.points[0]?.X === 0 ? 1e-5 : 1 - 1e-5;
  return /** @type {import("../src/physics/hull").TieEnd} */ (
    e.points[Math.floor((e.points.length - 1) / 2)]
  ).X;
}

/**
 * The system of the file after `--system`, or null without one.
 * @returns {Promise<{ id: string, params: import("../src/physics/gibbs").Params, window: import("../src/physics/plotWindow").PlotWindow }[] | null>}
 */
async function fileSystem() {
  const at = process.argv.indexOf("--system");
  if (at < 0) return null;
  const { readFile } = await import("node:fs/promises");
  const path = process.argv[at + 1];
  if (!path) throw new Error("--system needs a system file");
  const parsed = parseSystemFile(await readFile(path, "utf8"));
  if (!parsed.ok) throw new Error(`${path} is not a system file: ${parsed.problem}`);
  const { name, params, window } = parsed.value;
  return [{ id: name, params, window }];
}

const systems = (await fileSystem()) ?? [
  ...Object.entries(PANELS).map(([id, s]) => ({ id, ...s })),
  ...PRESETS.filter((p) => !(p.id in PANELS) && p.group !== "compound").map((p) => ({
    id: p.id,
    params: p.params,
    window: p.window,
  })),
  ...COMPOUND_PRESETS.map((p) => ({ id: p.id, params: p.params, window: p.window })),
];

/** The path's X₀ per system, and its points per X₀ for the comparison. */
const PATH_X0 = [0.25, 0.5, 0.75];
const PATH_POINTS = 16;
/**
 * Points this close to a path event are left out, K: pycalphad's minimiser can miss the stable
 * phases there, as at the events above; 10 K at a critical point.
 */
const PATH_EDGE = 2;

/**
 * The cooling path's checks of one system: at each X₀, H_lat (kJ/mol) at points of the path
 * spread over the window, away from its events.
 * @param {import("../src/physics/gibbs").Params} params
 * @param {import("../src/physics/plotWindow").PlotWindow} window
 */
function pathChecks(params, window) {
  const scanned = scan(params, window);
  const diagram = { scan: scanned, boundaries: boundaries(params, window, scanned) };
  return PATH_X0.map((X0) => {
    const path = coolingPath(params, diagram, X0);
    const away = (/** @type {number} */ T) =>
      path.events.every(
        (e) => Math.abs(e.T - T) > (e.kind === "critical" ? DT_CRITICAL : PATH_EDGE),
      );
    const points = path.legs.flatMap((l) => l.points).filter((p) => away(p.T));
    const rows = [];
    for (let k = 0; k < PATH_POINTS; k++) {
      const p = points[Math.round(((points.length - 1) * k) / (PATH_POINTS - 1))];
      if (p) rows.push({ T: p.T, Hlat: latentEnthalpy(params, p) });
    }
    return { X0, rows };
  });
}

/** Each preset's (or the system file's) cooling paths, for `--path`. */
const pathOut = async () =>
  ((await fileSystem()) ?? PRESETS).map(({ id, params, window }) => ({
    id,
    params,
    tdb: toTdb({ name: id, components: { A: "A", B: "B" }, params, window, auto: false }, ""),
    pathChecks: pathChecks(params, window),
  }));

const diagrams = () =>
  systems.map(({ id, params, window }) => {
    const { events } = scan(params, window);
    const eventChecks = events.map((e) => {
      const X = checkX(e);
      const side = (/** @type {number} */ dT) => ({
        T: e.T + dT,
        phases: phasesAt(params, X, e.T + dT),
      });
      const dT = e.kind === "critical" ? DT_CRITICAL : DT;
      // A second pair at twice the distance, which crosscheck.py falls back to (and reports).
      return {
        kind: e.kind,
        T: e.T,
        X,
        below: side(-dT),
        above: side(dT),
        wider: { below: side(-2 * dT), above: side(2 * dT) },
      };
    });
    const criticals = [params.alphaL, params.alphaS].filter((a) => a > 0).map(criticalT);
    const tieChecks = [];
    for (let k = 0; k < SAMPLES; k++) {
      const T = window.Tmin + ((window.Tmax - window.Tmin) * (k + 0.5)) / SAMPLES;
      if (events.some((e) => Math.abs(e.T - T) < 2)) continue;
      if (criticals.some((Tc) => Math.abs(Tc - T) < 10)) continue;
      const ties = sliceHull(params, T).ties.map((t) =>
        t.ends.map((e) => ({ phase: e.phase, X: e.X })),
      );
      tieChecks.push({ T, ties });
    }
    return {
      id,
      params,
      window,
      events: events.map((e) => ({ kind: e.kind, T: e.T, points: e.points })),
      eventChecks,
      tieChecks,
    };
  });

const out = process.argv.includes("--path") ? await pathOut() : diagrams();
process.stdout.write(JSON.stringify(out, null, 1));
