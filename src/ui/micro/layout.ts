// The layout of the cooling mode's microstructure (plan §9 phase 24, §10.4 item 12): the ledger
// of constituents at the cooling point's T as pieces of a square. Areas are mole fractions (A1);
// the shapes are conventions (A6).
//
// The square is a Voronoi tiling of 12 seeds from a generator seeded by X₀, so that a drag in T
// never reshuffles them (a drag of X₀ would, so the square waits for its release). Every
// constituent takes a *region*: the ring between two copies of a family of convex shapes, each
// scaled about its centre (the cells about their seeds). Scaled by k, the cells cover k² of the
// square, so the constituents nest as rings by area: primary grains at the cores (each cell scaled
// by √(their share), the liquid the background), a peritectic shell or a rim around what it grew
// on, a colony or the liquid outside, liquid pockets as a film on the grain boundaries. A colony is
// lamellae 4 px apart, at an angle of its own in each cell. Precipitates (dots of fixed size, their
// count following the amount) and droplets (discs) are scattered over their host's own ring, which
// grows by their area, so that what they cover leaves the host its own; what forms inside a droplet
// (a rim, a colony) rings the droplets in turn. Where what is scattered outweighs its host (over
// 60 % of the ring, or the host has gone), discs could not fill their share: the largest fills the
// ring and the rest are scattered over it; the key then names both as drawn (`swapped`). A host
// that has gone and holds nothing but what is scattered hands that to its own host.

import { type ConstituentAt, type ConstituentKind, type Ledger } from "../../physics/constituents";
import {
  cellsOf,
  discFamily,
  inRegion,
  random,
  regionArea,
  seedOf,
  TINY,
  type Family,
  type Region,
  type Shape,
} from "./geometry";

/** A colony's lamellar period, CSS px. */
export const LAMELLA_PX = 4;
/** A precipitate's radius, CSS px. */
export const DOT_PX = 1.6;
/** A droplet's radius, as a share of the square's side, and its least in CSS px. */
const DROPLET_SHARE = 1 / 22;
const DROPLET_MIN_PX = 4;
/** The scatter lattice's spacing, in radii: 2.2 leaves dots apart up to about 70 % cover. */
const LATTICE = 2.2;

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

/**
 * A constituent the swap draws the other way round: what is scattered filling its host's ring
 * ("fills"), or the host scattered over it ("strewn").
 */
export type Swap = "fills" | "strewn";

/** The microstructure at one T: its pieces in the order they are painted. */
export interface Micro {
  pieces: Piece[];
  /** The constituents the swap drew the other way round, which the key names as drawn. */
  swapped: Map<number, Swap>;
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
    n.own = c.phases.filter((p) => p.f > TINY).map((p) => ({ phase: p.id, share: p.f / c.total }));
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
function arrange(
  n: Node,
  region: Region,
  side: number,
  X0: number,
  out: Piece[],
  swapped: Map<number, Swap>,
): void {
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
    swapped.set(filler.id, "fills");
  } else if (n.ownTotal > 0 && scattered.length === 1 && strewn / (n.ownTotal + strewn) > SWAP) {
    filler = scattered[0]!;
    scattered = [ownOf(n)];
    swapped.set(filler.id, "fills");
    swapped.set(n.id, "strewn");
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
    if (item.node) arrange(item.node, part, side, X0, out, swapped);
    else if (filler) {
      ownRegion = part;
      arrange(filler, part, side, X0, out, swapped);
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
    arrange(c, { family: discFamily(discs), k0: 0, k1: 1 }, side, X0, out, swapped);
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
  const swapped = new Map<number, Swap>();
  const root = treeOf(l, at);
  if (root.total > 0) arrange(root, { family: cells, k0: 0, k1: 1 }, side, X0, pieces, swapped);
  return { pieces, swapped };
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
