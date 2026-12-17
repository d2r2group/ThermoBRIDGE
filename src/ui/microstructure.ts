// The cooling mode's microstructure (plan §9 phase 24, §10.4 item 12): a square schematic of the
// ledger of constituents at the cooling point's T, with a key below it naming each constituent
// and its share. Areas are mole fractions (A1); the shapes are conventions (A6).
//
// The square is a Voronoi tiling of 12 seeds from a generator seeded by X₀, so that a drag in T
// never reshuffles them (a drag of X₀ would, so the square waits for its release). Every constituent takes a *region*: the ring between two copies of a
// family of convex shapes, each scaled about its centre (the cells about their seeds). Scaled by
// k, the cells cover k² of the square, so the constituents nest as rings by area: primary grains
// at the cores (each cell scaled by √(their share), the liquid the background), a peritectic shell
// or a rim around what it grew on, a colony or the liquid outside, liquid pockets as a film on the
// grain boundaries. A colony is lamellae 4 px apart, at an angle of its own in each cell.
// Precipitates (dots of fixed size, their count following the amount) and droplets (discs) are
// scattered over their host's own ring, which grows by their area, so that what they cover leaves
// the host its own; what forms inside a droplet (a rim, a colony) rings the droplets in turn.
// Where what is scattered outweighs its host (over 60 % of the ring, or the host has gone), discs
// could not fill their share: the largest fills the ring and the rest are scattered over it. A
// host that has gone and holds nothing but what is scattered hands that to its own host.

import { COOLING_FAILED, type PanelHandle } from "./panel";
import { Delaunay, select, type Selection } from "d3";
import {
  constituentsAt,
  type ConstituentAt,
  type ConstituentKind,
  type Ledger,
} from "../physics/constituents";
import { mixtureNames, type NameRules } from "../physics/fields";
import { COMPOUND, LIQUID } from "../physics/gibbs";
import { formatTemperature, pct } from "./format";
import { changed, type State, type Store } from "./state";
import { uniqueId } from "./dom";

/** The number of grains, and so of the Voronoi tiling's seeds. */
export const SEEDS = 12;
/** A colony's lamellar period, CSS px. */
export const LAMELLA_PX = 4;
/** A precipitate's radius, CSS px. */
export const DOT_PX = 1.6;
/** A droplet's radius, as a share of the square's side, and its least in CSS px. */
const DROPLET_SHARE = 1 / 22;
const DROPLET_MIN_PX = 4;
/** The scatter lattice's spacing, in radii: 2.2 leaves dots apart up to about 70 % cover. */
const LATTICE = 2.2;
/** Shares below this are rounding, not a constituent. */
const TINY = 1e-9;

// ---------------------------------------------------------------------------------------------
// Seeds and shapes.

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
const seedOf = (X0: number, salt = 0) =>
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
interface DiscFamily extends Family {
  /** Whether a disc comes within `pad` of (x, y): its centre nearer than its radius plus `pad`. */
  near(x: number, y: number, pad: number): boolean;
}

/** Discs as a family, looked up through a grid of buckets. */
function discFamily(shapes: Shape[]): DiscFamily {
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

// ---------------------------------------------------------------------------------------------
// The constituents as a tree of hosts, and their regions.

/** A phase of a piece, with its share of the piece (lamellae when there are several). */
export interface PiecePhase {
  /** The ledger phase. */
  phase: number;
  share: number;
}

/** One constituent's part of the drawing: a region and what fills it. */
export interface Piece {
  constituent: number;
  kind: ConstituentKind;
  region: Region;
  phases: PiecePhase[];
  /** The lamellar period, in the unit square's units. */
  period: number;
}

/** The microstructure at one T: its pieces in the order they are painted. */
export interface Micro {
  pieces: Piece[];
}

/** Constituents scattered over their host, not ringed. */
const SCATTERED: readonly ConstituentKind[] = ["precipitates", "droplets"];

/** The order of the rings in a region, inside out; the constituent's own amount is 1. */
const RANK: Partial<Record<ConstituentKind, number>> = {
  primary: 0,
  shell: 2,
  rim: 2,
  colony: 3,
  liquid: 4,
  pockets: 5,
};
const OWN_RANK = 1;

interface Node {
  id: number;
  kind: ConstituentKind;
  formedAt: number;
  own: PiecePhase[];
  ownTotal: number;
  total: number;
  children: Node[];
}

/**
 * The constituents at T as a tree: each under its host, a host that has gone kept (with nothing of
 * its own) while anything sits in it, so that what replaced it takes its place.
 */
function treeOf(l: Ledger, at: readonly ConstituentAt[]): Node {
  const nodes = new Map<number, Node>();
  const node = (id: number): Node => {
    let n = nodes.get(id);
    if (!n) {
      const c = l.constituents[id]!;
      n = { id, kind: c.kind, formedAt: c.formedAt, own: [], ownTotal: 0, total: 0, children: [] };
      nodes.set(id, n);
    }
    return n;
  };
  const root: Node = {
    id: -1,
    kind: "liquid",
    formedAt: Infinity,
    own: [],
    ownTotal: 0,
    total: 0,
    children: [],
  };
  for (const c of at) {
    if (!(c.total > TINY)) continue;
    const n = node(c.constituent.id);
    n.own = c.phases
      .filter((p) => p.amount > TINY)
      .map((p) => ({ phase: p.phase.id, share: p.amount / c.total }));
    n.ownTotal = c.total;
  }
  // Each node with anything in it, and its hosts, under their own hosts.
  const linked = new Set<number>();
  const link = (n: Node) => {
    if (linked.has(n.id)) return;
    linked.add(n.id);
    const host = l.constituents[n.id]!.host;
    const parent = host === null ? root : node(host);
    parent.children.push(n);
    if (parent !== root) link(parent);
  };
  for (const n of [...nodes.values()]) if (n.ownTotal > 0) link(n);
  const total = (n: Node): number =>
    (n.total = n.ownTotal + n.children.reduce((a, c) => a + total(c), 0));
  total(root);
  hoist(root);
  return root;
}

/** Moves what is scattered in a host that holds nothing else to the host's own host. */
function hoist(n: Node): void {
  for (const c of n.children) hoist(c);
  n.children = n.children.flatMap((c) =>
    c.ownTotal === 0 && c.children.every((g) => SCATTERED.includes(g.kind)) ? c.children : [c],
  );
}

/** A scatter's lattice: its candidate centres in the order they are tried, and its discs' angle. */
interface Lattice {
  /** The centres' x and y, interleaved: packed, since a lattice holds thousands. */
  candidates: Float64Array;
  angle: number;
}

/** The lattices made, by seed and base radius: they depend on nothing else. */
const lattices = new Map<string, Lattice>();
/** How many lattices are kept, about 120 kB each; a Play run of one X₀ uses a few. */
const LATTICES_KEPT = 32;

/** The hexagonal lattice over the square for `seed` and base radius `r0`, jittered and shuffled. */
function latticeOf(seed: number, r0: number): Lattice {
  const key = `${seed} ${r0}`;
  let lattice = lattices.get(key);
  if (lattice) return lattice;
  const d = LATTICE * r0;
  const next = random(seed);
  const ox = d * next();
  const oy = d * next();
  const jitter = 0.05 * d;
  const candidates: [number, number][] = [];
  const dy = (d * Math.sqrt(3)) / 2;
  for (let j = 0, y = oy - dy; y < 1 + dy; j++, y += dy) {
    for (let x = ox - d + (j % 2 ? d / 2 : 0); x < 1 + d; x += d) {
      candidates.push([x + jitter * (2 * next() - 1), y + jitter * (2 * next() - 1)]);
    }
  }
  for (let i = candidates.length - 1; i > 0; i--) {
    const k = Math.floor(next() * (i + 1));
    [candidates[i], candidates[k]] = [candidates[k]!, candidates[i]!];
  }
  lattice = { candidates: Float64Array.from(candidates.flat()), angle: Math.PI * next() };
  if (lattices.size >= LATTICES_KEPT) lattices.delete(lattices.keys().next().value!);
  lattices.set(key, lattice);
  return lattice;
}

/** Scatters discs of area `area` over `target`, apart from `taken`, from the lattice of `seed`. */
function scatter(target: Region, area: number, r0: number, seed: number, taken: Shape[]): Shape[] {
  const room = regionArea(target);
  if (!(area > 0) || !(room > 0)) return [];
  const q = Math.min(1, area / room);
  // Above about 2/3 of the room the dots grow to fill it, keeping the lattice.
  let r = q > 0.67 ? r0 * Math.sqrt(1.48 * q) : r0;
  let n = Math.max(1, Math.round(area / (Math.PI * r * r)));
  r = Math.sqrt(area / (n * Math.PI));
  const { candidates, angle } = latticeOf(seed, r0);
  const clear = taken.length > 0 ? discFamily(taken) : null;
  // The first n free candidates: inside the square, so that no disc loses area over its edge,
  // in the target and apart from what is taken.
  const free: [number, number][] = [];
  for (let i = 0; i < candidates.length; i += 2) {
    const x = candidates[i]!;
    const y = candidates[i + 1]!;
    if (x < r || x > 1 - r || y < r || y > 1 - r) continue;
    if (inRegion(target, x, y) < 0 || clear?.near(x, y, r)) continue;
    free.push([x, y]);
    if (free.length === n) break;
  }
  if (free.length < n) {
    n = free.length;
    if (n === 0) return [];
    r = Math.sqrt(area / (n * Math.PI));
  }
  return free.map(([cx, cy]) => ({ cx, cy, poly: null, r, angle }));
}

/** The base radius of what `kind` scatters, in the unit square's units, for a side of `side` px. */
const baseRadius = (kind: ConstituentKind, side: number) =>
  kind === "droplets" ? Math.max(DROPLET_SHARE, DROPLET_MIN_PX / side) : DOT_PX / side;

/** Splits `region` into rings of the given amounts, inside out. */
function rings(region: Region, amounts: readonly number[]): Region[] {
  const sum = amounts.reduce((a, x) => a + x, 0);
  const span = region.k1 * region.k1 - region.k0 * region.k0;
  let acc = region.k0 * region.k0;
  let k = region.k0;
  return amounts.map((a, i) => {
    const k0 = k;
    acc += (span * a) / sum;
    k = i === amounts.length - 1 ? region.k1 : Math.sqrt(Math.max(0, acc));
    return { family: region.family, k0, k1: k };
  });
}

/** Above this share of their ring, what is scattered fills the ring and its host is scattered. */
const SWAP = 0.6;

/** `n`'s own amount alone, as a constituent with nothing in it. */
const ownOf = (n: Node): Node => ({ ...n, total: n.ownTotal, children: [] });

/** Places `n`, which fills `region`, appending its pieces in the order they are painted. */
function arrange(n: Node, region: Region, side: number, X0: number, out: Piece[]): void {
  const period = LAMELLA_PX / side;
  let scattered = n.children.filter((c) => SCATTERED.includes(c.kind) && c.total > 0);
  const layers = n.children.filter((c) => !SCATTERED.includes(c.kind) && c.total > 0);
  const strewn = scattered.reduce((a, c) => a + c.total, 0);
  // The ring of n's own amount, which what is scattered sits in. Where what is scattered
  // outweighs the rest (or is all there is), discs could not fill their share: the largest of
  // them fills the ring instead, and the rest, n's own amount included, are scattered over it.
  let filler: Node | null = null;
  if (
    n.ownTotal === 0 &&
    scattered.length > 0 &&
    (layers.length === 0 || strewn / n.total > SWAP)
  ) {
    filler = scattered.reduce((m, c) => (c.total > m.total ? c : m));
    scattered = scattered.filter((c) => c !== filler);
  } else if (n.ownTotal > 0 && scattered.length === 1 && strewn / (n.ownTotal + strewn) > SWAP) {
    filler = scattered[0]!;
    scattered = [ownOf(n)];
  }
  const own = n.ownTotal > 0 || filler !== null;
  const items: { node: Node | null; amount: number; rank: number }[] = layers
    .map((c) => ({ node: c as Node | null, amount: c.total, rank: RANK[c.kind] ?? OWN_RANK }))
    .sort((a, b) => a.rank - b.rank || b.node!.formedAt - a.node!.formedAt);
  if (own) {
    const at = items.findIndex((i) => i.rank > OWN_RANK);
    items.splice(at < 0 ? items.length : at, 0, {
      node: null,
      amount: n.ownTotal + strewn,
      rank: OWN_RANK,
    });
  }
  const parts =
    items.length > 0
      ? rings(
          region,
          items.map((i) => i.amount),
        )
      : [];
  let ownRegion: Region | null = null;
  items.forEach((item, k) => {
    const part = parts[k]!;
    if (item.node) arrange(item.node, part, side, X0, out);
    else if (filler) {
      ownRegion = part;
      arrange(filler, part, side, X0, out);
    } else {
      ownRegion = part;
      out.push({ constituent: n.id, kind: n.kind, region: part, phases: n.own, period });
    }
  });
  if (scattered.length === 0) return;
  const target = ownRegion ?? region;
  const scale = regionArea(region) / n.total;
  const taken: Shape[] = [];
  for (const c of scattered) {
    const discs = scatter(
      target,
      c.total * scale,
      baseRadius(c.kind, side),
      seedOf(X0, 100 + c.id),
      taken,
    );
    taken.push(...discs);
    if (discs.length === 0) continue;
    arrange(c, { family: discFamily(discs), k0: 0, k1: 1 }, side, X0, out);
  }
}

/** The microstructure for the constituents `at` of ledger `l`, X₀'s grains, a `side` px square. */
export function layoutMicro(
  l: Ledger,
  at: readonly ConstituentAt[],
  X0: number,
  side: number,
  cells: Family = cellsOf(X0),
): Micro {
  const pieces: Piece[] = [];
  const root = treeOf(l, at);
  if (root.total > 0) arrange(root, { family: cells, k0: 0, k1: 1 }, side, X0, pieces);
  return { pieces };
}

/**
 * What is painted at (x, y) of the unit square: the last piece there and the phase of its
 * lamella there, or null. The drawn areas the tests measure.
 */
export function paintedAt(
  micro: Micro,
  x: number,
  y: number,
): { piece: Piece; phase: number } | null {
  for (let i = micro.pieces.length - 1; i >= 0; i--) {
    const piece = micro.pieces[i]!;
    const k = inRegion(piece.region, x, y);
    if (k < 0) continue;
    return { piece, phase: lamellaAt(piece, piece.region.family.shapes[k]!, x, y) };
  }
  return null;
}

/** The phase of the lamella at (x, y) of a piece in shape `s`. */
function lamellaAt(piece: Piece, s: Shape, x: number, y: number): number {
  const { phases, period } = piece;
  if (phases.length === 1) return phases[0]!.phase;
  const u = (x * Math.cos(s.angle) + y * Math.sin(s.angle)) / period;
  const f = u - Math.floor(u);
  let acc = 0;
  for (const p of phases) {
    acc += p.share;
    if (f < acc) return p.phase;
  }
  return phases[phases.length - 1]!.phase;
}

// ---------------------------------------------------------------------------------------------
// Names, colours and the key.

/** The colour of a ledger phase: the solid's two shades, the liquid's two, the compound. */
export type Tint = "alpha" | "beta" | "l1" | "l2" | "compound";

/** Each tint's custom property (styles/tokens.css). */
export const TINTS: Record<Tint, string> = {
  alpha: "--micro-alpha",
  beta: "--micro-beta",
  l1: "--micro-l1",
  l2: "--micro-l2",
  compound: "--micro-compound",
};

/** The tint of a phase named `name`: β and the second of a pair (α₂, L₂) the darker shade. */
function tintOf(phase: string, name: string): Tint {
  if (phase === COMPOUND) return "compound";
  const second = name === "β" || name.endsWith("₂");
  if (phase === LIQUID) return second ? "l2" : "l1";
  return second ? "beta" : "alpha";
}

/** The mixture of a ledger row: its phases present, with their X. */
function presentAt(l: Ledger, row: Ledger["rows"][number]) {
  const held = new Map<number, number>();
  l.slots.forEach((s, k) => held.set(s.phase, (held.get(s.phase) ?? 0) + (row.amounts[k] ?? 0)));
  return l.phases.filter((p) => row.X[p.id] !== null && (held.get(p.id) ?? 0) > 0);
}

const tintCache = new WeakMap<Ledger, Map<number, Tint>>();

/**
 * Each ledger phase's tint, from its name where it first appears, so that it keeps its colour
 * (L₂ droplets stay the darker teal when L₁ has gone).
 */
export function tintsOf(l: Ledger, rules: NameRules): Map<number, Tint> {
  let tints = tintCache.get(l);
  if (tints) return tints;
  tints = new Map();
  for (const row of l.rows) {
    const present = presentAt(l, row);
    const names = mixtureNames(
      rules,
      present.map((p) => ({ phase: p.phase, X: row.X[p.id]! })),
    );
    present.forEach((p, k) => {
      if (!tints!.has(p.id)) tints!.set(p.id, tintOf(p.phase, names[k]!));
    });
  }
  tintCache.set(l, tints);
  return tints;
}

/** A line of the key: a constituent's name, its phases' tints and its share of the whole. */
export interface KeyItem {
  text: string;
  tints: Tint[];
  /** Its share, 0–1. */
  share: number;
  /** Its share in whole percent, the key's adding up to 100. */
  percent: number;
}

/** "liquid" for L, else the liquid's name. */
const liquidWord = (name: string) => (name === "L" ? "liquid" : name);

/** A constituent's name in the key, from its kind and its phases' names. */
function keyText(c: ConstituentAt, names: Map<number, string>): string {
  const ps = [...c.phases].sort((a, b) => b.amount - a.amount);
  const name = names.get(ps[0]!.phase.id) ?? "?";
  const all = ps.map((p) => names.get(p.phase.id) ?? "?");
  switch (c.constituent.kind) {
    case "liquid":
      return liquidWord(name);
    case "primary":
      return `primary ${name}`;
    case "droplets":
      return `${name} droplets`;
    case "pockets":
      return `${liquidWord(name)} pockets`;
    case "precipitates":
      return `${name} precipitates`;
    case "shell":
      return `${name} shell`;
    case "rim":
      return `${name} rim`;
    case "colony": {
      const sorted = [...c.phases].sort((a, b) => a.X - b.X).map((p) => names.get(p.phase.id));
      return `${c.constituent.event ?? "lamellar"} (${sorted.join(" + ")})`;
    }
  }
  return all.join(" + ");
}

/** Whole percentages of `shares` (which add to 1) that add up to 100, by largest remainder. */
export function percentsOf(shares: readonly number[]): number[] {
  const raw = shares.map((s) => 100 * s);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, x) => a + x, 0);
  const order = raw.map((r, k) => ({ k, rem: r - Math.floor(r) })).sort((a, b) => b.rem - a.rem);
  for (const { k } of order) {
    if (left <= 0) break;
    out[k]!++;
    left--;
  }
  return out;
}

/**
 * The key for the constituents `at`: one line per name, in the order they formed, so that
 * precipitates in several hosts read as one.
 */
export function keyOf(l: Ledger, at: readonly ConstituentAt[], rules: NameRules): KeyItem[] {
  const present = new Map<number, number>();
  for (const c of at) for (const p of c.phases) present.set(p.phase.id, p.X);
  const ids = [...present.keys()].sort((a, b) => a - b);
  const names = mixtureNames(
    rules,
    ids.map((id) => ({ phase: l.phases[id]!.phase, X: present.get(id)! })),
  );
  const nameOf = new Map(ids.map((id, k) => [id, names[k]!]));
  const tints = tintsOf(l, rules);
  const items = new Map<string, Omit<KeyItem, "percent">>();
  const sorted = [...at]
    .filter((c) => c.total > TINY)
    .sort(
      (a, b) =>
        b.constituent.formedAt - a.constituent.formedAt || a.constituent.id - b.constituent.id,
    );
  for (const c of sorted) {
    const text = keyText(c, nameOf);
    const item = items.get(text);
    if (item) item.share += c.total;
    else {
      const phases =
        c.constituent.kind === "colony"
          ? [...c.phases].sort((a, b) => a.X - b.X)
          : [...c.phases].sort((a, b) => b.amount - a.amount);
      items.set(text, {
        text,
        tints: phases.map((p) => tints.get(p.phase.id) ?? "alpha"),
        share: c.total,
      });
    }
  }
  const list = [...items.values()];
  const sum = list.reduce((a, i) => a + i.share, 0) || 1;
  const percents = percentsOf(list.map((i) => i.share / sum));
  return list.map((i, k) => ({ ...i, percent: percents[k]! }));
}

/** A key line as text: "primary α 42 %", or "< 1 %" for a trace. */
export const keyLine = (item: KeyItem) =>
  `${item.text} ${item.percent === 0 ? `<\u00a01\u00a0%` : pct(item.percent)}`;

// ---------------------------------------------------------------------------------------------
// The panel.

/** Where the square sits in its SVG, and its side, CSS px. */
export interface MicroGeometry {
  side: number;
  margin: { top: number; right: number; bottom: number; left: number };
}

/** A line of the key, its swatch and its gap to the next, CSS px. */
const KEY_LINE = 16;
/** How many layouts the view keeps per path; a Play run makes one per frame. */
const LAYOUTS_KEPT = 64;
const KEY_GAP = 10;
const SWATCH = 10;

/** A scaled copy of a shape as path data, in px. */
function shapePath(s: Shape, k: number, px: number): string {
  if (k <= 0) return "";
  if (!s.poly) {
    const r = s.r * k * px;
    const x = s.cx * px;
    const y = s.cy * px;
    return `M${f(x - r)},${f(y)}a${f(r)},${f(r)} 0 1,0 ${f(2 * r)},0a${f(r)},${f(r)} 0 1,0 ${f(-2 * r)},0Z`;
  }
  return (
    s.poly
      .map(
        ([x, y], i) =>
          `${i ? "L" : "M"}${f((s.cx + k * (x - s.cx)) * px)},${f((s.cy + k * (y - s.cy)) * px)}`,
      )
      .join("") + "Z"
  );
}

/** A coordinate to 0.01 px. */
const f = (v: number) => String(Math.round(v * 100) / 100);

/** The path data of a piece's ring in the shapes `which` (all by default), in px. */
function ringPath(region: Region, px: number, which?: readonly number[]): string {
  const shapes = which ? which.map((k) => region.family.shapes[k]!) : region.family.shapes;
  return shapes.map((s) => shapePath(s, region.k1, px) + shapePath(s, region.k0, px)).join("");
}

/** The tint's colour as a CSS value. */
const colour = (t: Tint) => `var(${TINTS[t]})`;

/**
 * Builds the microstructure's SVG in `box`, the square with its key under it. It draws in the
 * cooling mode only; `resize` gives it its size. While X₀ is dragged (`State.x0Moving`) it keeps
 * its last drawing, faded, until the release.
 */
export function createMicrostructure(box: HTMLElement, store: Store): PanelHandle<MicroGeometry> {
  const svg = select(box).append("svg").attr("class", "microstructure").attr("role", "img");
  const defs = svg.append("defs");
  const square = svg.append("g").attr("class", "micro-square");
  const pieces = square.append("g").attr("class", "micro-pieces");
  const frame = square.append("rect").attr("class", "micro-frame").attr("aria-hidden", "true");
  const empty = square.append("text").attr("class", "micro-empty").text(COOLING_FAILED);
  const key = svg.append("g").attr("class", "micro-key").attr("aria-hidden", "true");
  let own: MicroGeometry = { side: 0, margin: { top: 0, right: 0, bottom: 0, left: 0 } };
  let cells: { X0: number; family: Family } | null = null;
  const cellsFor = (X0: number) => {
    if (cells?.X0 !== X0) cells = { X0, family: cellsOf(X0) };
    return cells.family;
  };
  // The layouts made for each path's ledger, by T and side, so that a redraw of the same state
  // (a resize back, the figure export's redraw) lays nothing out again.
  const layouts = new WeakMap<Ledger, Map<string, Micro>>();
  const layoutFor = (
    l: Ledger,
    at: readonly ConstituentAt[],
    X0: number,
    T: number,
    side: number,
  ) => {
    let made = layouts.get(l);
    if (!made) layouts.set(l, (made = new Map()));
    const key = `${T} ${side}`;
    let micro = made.get(key);
    if (!micro) {
      micro = layoutMicro(l, at, X0, side, cellsFor(X0));
      if (made.size >= LAYOUTS_KEPT) made.delete(made.keys().next().value!);
      made.set(key, micro);
    }
    return micro;
  };
  // A unique prefix for the lamellae's patterns, should the page hold more than one panel.
  const prefix = uniqueId("micro");

  const draw = (state: Readonly<State>, geometry: MicroGeometry = own) => {
    if (state.mode !== "cool" || geometry.side <= 0) return;
    const { side, margin } = geometry;
    square.attr("transform", `translate(${margin.left},${margin.top})`);
    frame.attr("width", side).attr("height", side);
    const cooling = state.cooling;
    empty
      .attr("display", cooling ? "none" : null)
      .attr("x", side / 2)
      .attr("y", side / 2);
    let items: KeyItem[] = [];
    let paint: Paint = { paths: [], patterns: [] };
    if (cooling) {
      const at = constituentsAt(cooling.ledger, state.cut);
      const rules = state.diagram.naming;
      const micro = layoutFor(cooling.ledger, at, cooling.X0, state.cut, side);
      paint = paintOf(micro, tintsOf(cooling.ledger, rules), side, prefix);
      items = keyOf(cooling.ledger, at, rules);
    }
    drawPieces(pieces, defs, paint);
    drawKey(key, items, side, margin);
    const height = margin.top + side + (items.length ? KEY_GAP + items.length * KEY_LINE : 0);
    svg.attr("width", margin.left + side + margin.right).attr("height", height + margin.bottom);
    svg.attr(
      "aria-label",
      cooling
        ? `Microstructure at ${formatTemperature(state.cut)}: ${items.map(keyLine).join(", ")}`
        : `Microstructure: ${COOLING_FAILED.toLowerCase()}`,
    );
  };

  // While X₀ is dragged the square keeps its last grains, faded, and redraws on the release, as
  // each X₀ would reshuffle them.
  store.watch(["x0Moving", "mode", "cooling", "cut", "diagram"], (state, prev) => {
    svg.classed("held", state.x0Moving);
    if (state.x0Moving && !changed(state, prev, ["mode", "diagram"])) return;
    draw(state);
  });

  return {
    svg: svg.node()!,
    resize(geometry) {
      own = geometry;
      draw(store.state);
    },
    draw,
  };
}

/** One path of the square: a piece, or a colony's shapes at one angle. */
interface PiecePath {
  /** The piece's constituent, with the angle's place for a colony; unique in the drawing. */
  key: string;
  liquid: boolean;
  kind: ConstituentKind;
  fill: string;
  d: string;
}

/** A colony's lamellae at one angle: stripes of the phases' shares of the period. */
interface Pattern {
  id: string;
  period: number;
  angle: number;
  stripes: { x: number; width: number; fill: string }[];
}

/** What the square paints: its paths in order, and the patterns they use. */
interface Paint {
  paths: PiecePath[];
  patterns: Pattern[];
}

/** The paths and patterns of `micro` on a `side` px square, the patterns' ids from `prefix`. */
function paintOf(micro: Micro, tints: Map<number, Tint>, side: number, prefix: string): Paint {
  const paths: PiecePath[] = [];
  const patterns: Pattern[] = [];
  const seen = new Map<number, number>();
  for (const piece of micro.pieces) {
    const tintAt = (p: PiecePhase) => tints.get(p.phase) ?? "alpha";
    const liquid = piece.phases.every((p) => {
      const t = tintAt(p);
      return t === "l1" || t === "l2";
    });
    // A constituent is one piece, but should one come twice, its keys stay apart.
    const n = seen.get(piece.constituent) ?? 0;
    seen.set(piece.constituent, n + 1);
    const base = `${piece.constituent}${n ? `.${n}` : ""}`;
    const { kind } = piece;
    if (piece.phases.length === 1) {
      const fill = colour(tintAt(piece.phases[0]!));
      paths.push({ key: base, liquid, kind, fill, d: ringPath(piece.region, side) });
      continue;
    }
    // Lamellae: one pattern per angle, its stripes the phases' shares of the period.
    const byAngle = new Map<number, number[]>();
    piece.region.family.shapes.forEach((s, k) => {
      const list = byAngle.get(s.angle);
      if (list) list.push(k);
      else byAngle.set(s.angle, [k]);
    });
    const period = piece.period * side;
    [...byAngle].forEach(([angle, which], j) => {
      const id = `${prefix}-${base}-${j}`;
      let x = 0;
      const stripes = piece.phases.map((p) => {
        const stripe = { x, width: p.share * period, fill: colour(tintAt(p)) };
        x += stripe.width;
        return stripe;
      });
      patterns.push({ id, period, angle, stripes });
      const d = ringPath(piece.region, side, which);
      paths.push({ key: `${base}-${j}`, liquid, kind, fill: `url(#${id})`, d });
    });
  }
  return { paths, patterns };
}

/** Paints `paint` into `group`, its patterns in `defs`, each joined by its key. */
function drawPieces(
  group: Selection<SVGGElement, unknown, null, undefined>,
  defs: Selection<SVGDefsElement, unknown, null, undefined>,
  { paths, patterns }: Paint,
): void {
  defs
    .selectAll<SVGPatternElement, Pattern>("pattern")
    .data(patterns, (p) => p.id)
    .join((enter) => enter.append("pattern").attr("patternUnits", "userSpaceOnUse"))
    .attr("id", (p) => p.id)
    .attr("width", (p) => p.period)
    .attr("height", (p) => p.period)
    .attr("patternTransform", (p) => `rotate(${f((p.angle * 180) / Math.PI)})`)
    .each(function (p) {
      select(this)
        .selectAll("rect")
        .data(p.stripes)
        .join("rect")
        .attr("x", (r) => f(r.x))
        .attr("y", 0)
        .attr("width", (r) => f(r.width))
        .attr("height", p.period)
        .style("fill", (r) => r.fill);
    });
  group
    .selectAll<SVGPathElement, PiecePath>("path")
    .data(paths, (p) => p.key)
    .join((enter) => enter.append("path").attr("fill-rule", "evenodd"))
    .attr("class", (p) => `micro-piece${p.liquid ? " liquid" : ""}`)
    .attr("data-kind", (p) => p.kind)
    .style("fill", (p) => p.fill)
    .attr("d", (p) => p.d)
    // In the order they are painted.
    .order();
}

/** Draws the key under the square: a swatch and a line per item, each row joined by its text. */
function drawKey(
  key: Selection<SVGGElement, unknown, null, undefined>,
  items: readonly KeyItem[],
  side: number,
  margin: MicroGeometry["margin"],
): void {
  key.attr("transform", `translate(${margin.left},${margin.top + side + KEY_GAP})`);
  key
    .selectAll<SVGGElement, KeyItem>("g.micro-key-item")
    .data(items, keyLine)
    .join((enter) => {
      const row = enter.append("g").attr("class", "micro-key-item");
      row
        .append("rect")
        .attr("class", "micro-swatch-frame")
        .attr("y", 2)
        .attr("width", SWATCH)
        .attr("height", SWATCH);
      row
        .append("text")
        .attr("x", SWATCH + 6)
        .attr("y", SWATCH + 1);
      return row;
    })
    .attr("transform", (_, k) => `translate(0,${k * KEY_LINE})`)
    .each(function (item) {
      const row = select(this);
      const sw = item.tints.length;
      // The swatch's stripes under its frame.
      row
        .selectAll<SVGRectElement, Tint>("rect.micro-swatch")
        .data(item.tints)
        .join((enter) => enter.insert("rect", ".micro-swatch-frame").attr("class", "micro-swatch"))
        .attr("x", (_, j) => (j * SWATCH) / sw)
        .attr("y", 2)
        .attr("width", SWATCH / sw)
        .attr("height", SWATCH)
        .style("fill", (t) => colour(t));
      row.select("text").text(keyLine(item));
    })
    .order();
}
