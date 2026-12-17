// The microstructure's seeds and shapes (plan §9 phase 24): a generator seeded by X₀, the
// Voronoi tiling of its seeds, and families of convex shapes with their rings (micro/layout.ts).

import { Delaunay } from "d3";

/** The number of grains, and so of the Voronoi tiling's seeds. */
export const SEEDS = 12;
/** Shares below this are rounding, not a constituent. */
export const TINY = 1e-9;

/** A generator of numbers in [0, 1), mulberry32. */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seed from X₀ (to 10⁻⁶) and a salt: the same X₀ gives the same grains at any T. */
export const seedOf = (X0: number, salt = 0) =>
  Math.imul(Math.round(X0 * 1e6) + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);

/** The 12 seeds of the tiling for X₀, in the unit square, kept clear of its edges. */
export function seedsOf(X0: number, n = SEEDS): [number, number][] {
  const next = random(seedOf(X0));
  return Array.from({ length: n }, () => [0.04 + 0.92 * next(), 0.04 + 0.92 * next()]);
}

/**
 * A convex shape scaled about its centre: a Voronoi cell (`poly`, its corners) or a disc (`r`).
 * `angle` is the direction of a colony's lamellae in it, radians.
 */
export interface Shape {
  cx: number;
  cy: number;
  poly: [number, number][] | null;
  r: number;
  angle: number;
}

/** Shapes that do not overlap, with a lookup of the one holding a point. */
export interface Family {
  shapes: Shape[];
  /** Their area at scale 1, in the unit square's units. */
  area: number;
  /** The index of the shape whose scale-1 copy holds (x, y), or −1. */
  locate(x: number, y: number): number;
}

/** A ring of a family: each shape scaled by k1 less the same shape scaled by k0, 0 ≤ k0 < k1 ≤ 1. */
export interface Region {
  family: Family;
  k0: number;
  k1: number;
}

/** The area of a region, in the unit square's units. */
export const regionArea = (r: Region) => r.family.area * (r.k1 * r.k1 - r.k0 * r.k0);

/**
 * The scale at which `s` reaches (x, y), its gauge: |p − c| / r for a disc, and for a polygon the
 * largest over its edges of the distance from the centre along the edge's normal, relative to the
 * edge's own. A point is in the copy scaled by k when its gauge is below k.
 */
export function gauge(s: Shape, x: number, y: number): number {
  const dx = x - s.cx;
  const dy = y - s.cy;
  if (!s.poly) return Math.hypot(dx, dy) / s.r;
  let g = 0;
  const n = s.poly.length;
  for (let i = 0; i < n; i++) {
    const [vx, vy] = s.poly[i]!;
    const [wx, wy] = s.poly[(i + 1) % n]!;
    const nx = wy - vy;
    const ny = vx - wx;
    const h = (vx - s.cx) * nx + (vy - s.cy) * ny;
    if (h === 0) continue;
    g = Math.max(g, (dx * nx + dy * ny) / h);
  }
  return g;
}

/** The index of the shape whose part of the region holds (x, y), or −1 outside the region. */
export function inRegion(r: Region, x: number, y: number): number {
  const k = r.family.locate(x, y);
  if (k < 0) return -1;
  const g = gauge(r.family.shapes[k]!, x, y);
  return g >= r.k0 && g < r.k1 ? k : -1;
}

/** The Voronoi cells of the seeds, clipped to the unit square, each with its lamellae's angle. */
export function cellsOf(X0: number): Family {
  const seeds = seedsOf(X0);
  const delaunay = Delaunay.from(seeds);
  const voronoi = delaunay.voronoi([0, 0, 1, 1]);
  const angles = random(seedOf(X0, 1));
  const shapes = seeds.map(([cx, cy], i): Shape => {
    const ring = voronoi.cellPolygon(i) as [number, number][];
    return { cx, cy, poly: ring.slice(0, -1), r: 0, angle: Math.PI * angles() };
  });
  return {
    shapes,
    area: 1,
    locate: (x, y) => (x < 0 || x > 1 || y < 0 || y > 1 ? -1 : delaunay.find(x, y)),
  };
}

/** Discs as a family, with a lookup of those near a point. */
export interface DiscFamily extends Family {
  /** Whether a disc comes within `pad` of (x, y): its centre nearer than its radius plus `pad`. */
  near(x: number, y: number, pad: number): boolean;
}

/** Discs as a family, looked up through a grid of buckets. */
export function discFamily(shapes: Shape[]): DiscFamily {
  const rMax = Math.max(1e-9, ...shapes.map((s) => s.r));
  const cell = 2 * rMax;
  const buckets = new Map<string, number[]>();
  shapes.forEach((s, k) => {
    const key = `${Math.floor(s.cx / cell)},${Math.floor(s.cy / cell)}`;
    const list = buckets.get(key);
    if (list) list.push(k);
    else buckets.set(key, [k]);
  });
  /** The first disc within `reach` buckets of (x, y) for which `hit` holds, or −1. */
  const find = (x: number, y: number, reach: number, hit: (s: Shape) => boolean) => {
    const i = Math.floor(x / cell);
    const j = Math.floor(y / cell);
    for (let di = -reach; di <= reach; di++) {
      for (let dj = -reach; dj <= reach; dj++) {
        for (const k of buckets.get(`${i + di},${j + dj}`) ?? []) if (hit(shapes[k]!)) return k;
      }
    }
    return -1;
  };
  return {
    shapes,
    area: shapes.reduce((a, s) => a + Math.PI * s.r * s.r, 0),
    locate: (x, y) => find(x, y, 1, (s) => Math.hypot(x - s.cx, y - s.cy) < s.r),
    // A centre within rMax + pad lies at most that many cells away.
    near: (x, y, pad) =>
      find(
        x,
        y,
        Math.ceil((rMax + pad) / cell),
        (s) => Math.hypot(x - s.cx, y - s.cy) < s.r + pad,
      ) >= 0,
  };
}
