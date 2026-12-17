// The lever rule at the cut (plan §3 `lever`, §4 item 7): the field that holds the overall
// composition X₀ at T*, and in a two-phase field the fractions f₁ = (X₂ − X₀)/(X₂ − X₁) and
// f₂ = (X₀ − X₁)/(X₂ − X₁) of the phases at its ends. At an invariant temperature, where three
// phases coexist, the fractions are not fixed, so the three phases are listed without them.
// `leverFractions` finds the field and the fractions; `lever` names them as the diagram does.

import { nameField, type NameRules } from "./fields";
import type { PhaseId } from "./gibbs";
import type { Field, SingleField, TieField } from "./hull";

/** A phase of a mixture: its composition and its share f, a mole fraction of the whole. */
export interface PhaseShare {
  phase: PhaseId;
  X: number;
  f: number;
}

/** The field that holds X₀ and its phases' shares; at an invariant its two tie lines. */
export type Fractions =
  | { kind: "single"; X0: number; field: SingleField; phases: [PhaseShare] }
  | { kind: "tie"; X0: number; field: TieField; phases: [PhaseShare, PhaseShare] }
  | { kind: "invariant"; X0: number; left: TieField; right: TieField };

/** A phase of the lever rule, named as on the diagram. */
export type LeverPhase = PhaseShare & { name: string };

/** A phase at an invariant, whose share is not fixed. */
export type InvariantPhase = Omit<LeverPhase, "f">;

export type Lever =
  | { kind: "single"; X0: number; name: string; phases: [LeverPhase] }
  | { kind: "tie"; X0: number; name: string; phases: [LeverPhase, LeverPhase] }
  | { kind: "invariant"; X0: number; phases: [InvariantPhase, InvariantPhase, InvariantPhase] };

/**
 * The lever rule at X₀ (clamped into [0, 1]) on `fields`, the fields along the cut from
 * `fieldsAt`, unnamed. Within an invariant's span (the two tie lines that `fieldsAt` joins
 * through the middle phase it marks) it is the invariant; at a line compound's own X, the
 * compound alone; otherwise the tie line that holds X₀, ends included, or else the one-phase
 * field.
 */
export function leverFractions(X0: number, fields: readonly Field[]): Fractions {
  const X = Math.min(1, Math.max(0, X0));
  for (let k = 1; k + 1 < fields.length; k++) {
    const [left, mid, right] = [fields[k - 1]!, fields[k]!, fields[k + 1]!];
    if (mid.kind !== "single" || !mid.invariant) continue;
    if (left.kind !== "tie" || right.kind !== "tie") continue;
    if (X < left.ends[0].X || X > right.ends[1].X) continue;
    return { kind: "invariant", X0: X, left, right };
  }

  const point = fields.find(
    (f): f is SingleField => f.kind === "single" && f.X[0] === X && f.X[1] === X,
  );
  if (point) return singleAt(point, X);

  const tie = fields.find(
    (f): f is TieField => f.kind === "tie" && f.ends[0].X <= X && X <= f.ends[1].X,
  );
  if (tie) {
    const [p, q] = tie.ends;
    const span = q.X - p.X;
    return {
      kind: "tie",
      X0: X,
      field: tie,
      phases: [
        { phase: p.phase, X: p.X, f: (q.X - X) / span },
        { phase: q.phase, X: q.X, f: (X - p.X) / span },
      ],
    };
  }

  const single = fields.find(
    (f): f is SingleField => f.kind === "single" && f.X[0] <= X && X <= f.X[1],
  );
  if (!single) throw new RangeError(`no field along the cut holds X = ${X}`);
  return singleAt(single, X);
}

/** The lever rule in a one-phase field. */
const singleAt = (field: SingleField, X: number): Fractions => ({
  kind: "single",
  X0: X,
  field,
  phases: [{ phase: field.phase, X, f: 1 }],
});

/** `leverFractions` with the field and its phases named by `naming`, as on the diagram. */
export function lever(X0: number, fields: readonly Field[], naming: NameRules): Lever {
  const l = leverFractions(X0, fields);
  if (l.kind === "invariant") {
    const [a, b] = named(naming, l.left);
    const [, c] = named(naming, l.right);
    return { kind: "invariant", X0: l.X0, phases: [a, b, c] };
  }
  const name = nameField(naming, l.field).name;
  if (l.kind === "single") {
    return { kind: "single", X0: l.X0, name, phases: [{ ...l.phases[0], name }] };
  }
  const [p, q] = named(naming, l.field);
  return {
    kind: "tie",
    X0: l.X0,
    name,
    phases: [
      { ...l.phases[0], name: p.name },
      { ...l.phases[1], name: q.name },
    ],
  };
}

/** The two ends of a tie line, named as on the diagram. */
function named(naming: NameRules, tie: TieField): [InvariantPhase, InvariantPhase] {
  const n = nameField(naming, tie);
  if (n.kind !== "tie") throw new Error("a tie line is named as a tie line");
  return [
    { name: n.ends[0].name, phase: tie.ends[0].phase, X: tie.ends[0].X },
    { name: n.ends[1].name, phase: tie.ends[1].phase, X: tie.ends[1].X },
  ];
}
