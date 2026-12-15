// The enthalpies and the cooling curve of plan §9 phase 22. With Δc_p = 0 (§1) each phase's
// h = g − T ∂g/∂T is independent of T, and ideal mixing carries none, so h is the T-independent
// part of g (kJ/mol, relative to the pure liquids):
//
//   h_l = α_l X (1 − X)
//   h_s = −(1 − X) Δh_A − X Δh_B + α_s X (1 − X),  Δh_i = T_m,i Δs_i
//   a line compound: h_s's linear part at X_c plus Δh_f
//   a compound with a range: −(1 − X)(Δh_A − a_h) − X (Δh_B − b_h) + α_γ X (1 − X),
//     with a_h = Δh_f − α_γ X_c² and b_h = Δh_f − α_γ (1 − X_c)²
//
// The latent part of the mixture's enthalpy is H_lat = Σ f h(X), and H(T) = H_lat(T) +
// C_p (T − T_top), with one C_p = 3R for every phase (§10.4 item 3). The cooling curve is
// t(T) = (H(T_top) − H(T)) / Q̇ at a constant rate of heat extraction Q̇ = 1 kJ/mol per unit of t
// (§10.4 items 4 and 6): straight in one-phase fields, flatter in two-phase ones, and flat for
// L / Q̇ at each isothermal reaction.

import { COMPOUND, LIQUID, R, SOLID, type Params, type PhaseId } from "./gibbs";
import { isothermal, type CoolingPath, type PathPoint } from "./path";

/** The heat capacity of every phase, 3R (Dulong–Petit), kJ/(mol·K). */
export const CP = 3 * R;

/** h of a phase at composition X (the compound's own X_c for a line compound), kJ/mol. */
export function enthalpy(params: Params, phase: PhaseId, X: number): number {
  const dhA = (params.TmA * params.dsA) / 1000;
  const dhB = (params.TmB * params.dsB) / 1000;
  const xy = X * (1 - X);
  if (phase === LIQUID) return params.alphaL * xy;
  if (phase === SOLID) return -(1 - X) * dhA - X * dhB + params.alphaS * xy;
  const c = params.compound;
  if (phase !== COMPOUND || !c) throw new Error(`no phase ${phase}`);
  if (c.width === "line") return -(1 - c.Xc) * dhA - c.Xc * dhB + c.dhf;
  const ah = c.dhf - c.alphaG * c.Xc * c.Xc;
  const bh = c.dhf - c.alphaG * (1 - c.Xc) * (1 - c.Xc);
  return -(1 - X) * (dhA - ah) - X * (dhB - bh) + c.alphaG * xy;
}

/** H_lat = Σ f h(X) of a mixture, kJ/mol. */
export function latentEnthalpy(params: Params, point: PathPoint): number {
  let H = 0;
  for (const p of point.phases) H += p.f * enthalpy(params, p.phase, p.X);
  return H;
}

/** A point of the cooling curve: T, the enthalpy H (kJ/mol) and the time t. */
export interface CurvePoint {
  T: number;
  H: number;
  t: number;
}

/** A thermal arrest: an isothermal reaction, held for L / Q̇. */
export interface Arrest {
  /** The index of its event in the path's `events`. */
  event: number;
  T: number;
  /** When it starts and ends. */
  t0: number;
  t1: number;
  /** The latent heat L = H(T⁺) − H(T⁻), kJ/mol. */
  L: number;
}

export interface CoolingCurve {
  /** T decreasing, t increasing: each leg's points, so each path event's T twice. */
  points: CurvePoint[];
  arrests: Arrest[];
  /** t at the window's bottom. */
  duration: number;
}

/** The cooling curve of a path (§10.4 items 2–6). */
export function coolingCurve(params: Params, path: CoolingPath): CoolingCurve {
  const H = (p: PathPoint) => latentEnthalpy(params, p) + CP * (p.T - path.Ttop);
  const H0 = H(path.legs[0]!.points[0]!);
  const points: CurvePoint[] = [];
  let t = 0;
  for (const leg of path.legs) {
    for (const p of leg.points) {
      const h = H(p);
      // t never runs backwards: H falls on cooling, up to rounding at a boundary.
      t = Math.max(t, H0 - h);
      points.push({ T: p.T, H: h, t });
    }
  }
  const arrests: Arrest[] = [];
  // Leg k's last point is event k's `above`, leg k + 1's first its `below`.
  let at = 0;
  path.events.forEach((e, k) => {
    at += path.legs[k]!.points.length;
    if (!isothermal(e)) return;
    const above = points[at - 1]!;
    const below = points[at]!;
    arrests.push({ event: k, T: e.T, t0: above.t, t1: below.t, L: above.H - below.H });
  });
  return { points, arrests, duration: t };
}

/**
 * The time at which the cooling reaches T: on an arrest's T, its start. Above the window's top
 * 0, below its bottom the duration.
 */
export function timeAt(curve: CoolingCurve, T: number): number {
  const pts = curve.points;
  if (T >= pts[0]!.T) return 0;
  for (let k = 1; k < pts.length; k++) {
    const b = pts[k]!;
    if (b.T > T) continue;
    const a = pts[k - 1]!;
    return a.T === b.T ? a.t : a.t + ((a.T - T) / (a.T - b.T)) * (b.t - a.t);
  }
  return curve.duration;
}

/** The temperature at time t: held at an arrest's T while it lasts. */
export function temperatureAt(curve: CoolingCurve, t: number): number {
  const pts = curve.points;
  if (t <= 0) return pts[0]!.T;
  for (let k = 1; k < pts.length; k++) {
    const b = pts[k]!;
    if (b.t < t) continue;
    const a = pts[k - 1]!;
    return b.t === a.t ? b.T : a.T + ((t - a.t) / (b.t - a.t)) * (b.T - a.T);
  }
  return pts.at(-1)!.T;
}
