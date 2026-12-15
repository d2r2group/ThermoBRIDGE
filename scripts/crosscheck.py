"""Cross-checks ThermoBRIDGE's phase diagrams against pycalphad (plan §9 phases 2 and 12).

Every system of the app is exactly a CALPHAD system: pure liquids as the reference, pure solids
at G = -dh + ds*T, and the regular solution as the zeroth Redlich-Kister term. A line compound is
a stoichiometric phase GAMMA (A)_{1-Xc}(B)_{Xc}, and a compound with a range a substitutional
GAMMA whose end members lie a(T) and b(T) above the pure solids. This script runs
scripts/exportSystems.mjs, writes each system as a TDB database, and checks with pycalphad

- each event: the phases at the event's composition 0.5 K below and above it (10 K at a critical
  point) must be the app's. Close to an invariant pycalphad's minimiser can miss the stable
  phases; a check that fails there is repeated at twice the distance and, if it then agrees,
  reported as a note rather than a failure;
- the tie lines at a few temperatures: pycalphad's phase compositions at each tie line's middle
  must match the app's ends within 1e-3.

It is a development check, run by hand and not in CI. From the ThermoBRIDGE directory:

    uvx --with pycalphad python scripts/crosscheck.py

It exits with status 1 if any check fails.

With `--tdb <name>.tdb`, a database that the app's TDB export wrote (plan §9 phase 20), it checks
that file instead, against the app's results for the system file `<name>.json` beside it, which
the export's ZIP holds too. The elements are read from the file's header:

    uvx --with pycalphad python scripts/crosscheck.py --tdb Eutectic.tdb

With `--path` it checks instead each preset's cooling path (plan §9 phase 22): the latent part of
the enthalpy, H_lat(T), at points of the path at three X0, against pycalphad's HM from the
database the app's TDB export writes for it, to 1e-3 kJ/mol after one constant offset (the
reference states). HM has no heat-capacity term, as H_lat has none. With `--tdb` as well, it
checks that file's system:

    uvx --with pycalphad python scripts/crosscheck.py --path
"""

import argparse
import datetime
import json
import pathlib
import re
import subprocess
import sys
import warnings

import numpy as np
import pycalphad
from pycalphad import Database, equilibrium
from pycalphad import variables as v

HERE = pathlib.Path(__file__).resolve().parent
# The element names of the cross-check's own databases; an exported one names its own.
ELEMENTS = {"A": "A", "B": "B"}
SHORT = {"LIQUID": "L", "SOLID": "S", "GAMMA": "C"}
# The gas constant, J/(mol K), as in src/physics/gibbs.ts.
R = 8.314462618
# The largest difference between H_lat and pycalphad's HM, after one offset, J/mol.
H_TOL = 1.0
# Composition sets closer than this are one phase, and phases with less than this amount absent.
SAME_X = 1e-4
MIN_NP = 1e-8
X_TOL = 1e-3


def phases(params):
    """The phases of the system's database."""
    return ["LIQUID", "SOLID"] + (["GAMMA"] if params.get("compound") else [])


def linear(c0, c1):
    """c0 + c1*T as a TDB expression."""
    return f"{c0!r}{c1:+.17g}*T"


def gamma(params):
    """The compound's lines of the TDB database (plan §9 phase 12, CALPHAD form)."""
    c = params.get("compound")
    if not c:
        return ""
    dha = params["TmA"] * params["dsA"]
    dhb = params["TmB"] * params["dsB"]
    xc, dhf, dsf = c["Xc"], c["dhf"] * 1000, c["dsf"]
    if c["width"] == "line":
        g0 = -(1 - xc) * dha - xc * dhb + dhf
        g1 = (1 - xc) * params["dsA"] + xc * params["dsB"] - dsf
        return f"""PHASE GAMMA % 2 {1 - xc!r} {xc!r} !
CONSTITUENT GAMMA :A:B: !
PARAMETER G(GAMMA,A:B;0) 1 {linear(g0, g1)}; 10000 N !
"""
    alpha = c["alphaG"] * 1000
    a0 = dhf - alpha * xc**2
    a1 = -(dsf + R * np.log(1 - xc))
    b0 = dhf - alpha * (1 - xc) ** 2
    b1 = -(dsf + R * np.log(xc))
    return f"""PHASE GAMMA % 1 1 !
CONSTITUENT GAMMA :A,B: !
PARAMETER G(GAMMA,A;0) 1 {linear(-dha + a0, params["dsA"] + a1)}; 10000 N !
PARAMETER G(GAMMA,B;0) 1 {linear(-dhb + b0, params["dsB"] + b1)}; 10000 N !
PARAMETER L(GAMMA,A,B;0) 1 {alpha!r}; 10000 N !
"""


def tdb(params):
    """The system as a TDB database, in J/mol."""
    dha = params["TmA"] * params["dsA"]
    dhb = params["TmB"] * params["dsB"]
    return f"""
ELEMENT /-   ELECTRON_GAS 0 0 0 !
ELEMENT VA   VACUUM 0 0 0 !
ELEMENT A    BLANK 0 0 0 !
ELEMENT B    BLANK 0 0 0 !
TYPE_DEFINITION % SEQ * !
PHASE LIQUID % 1 1 !
CONSTITUENT LIQUID :A,B: !
PHASE SOLID % 1 1 !
CONSTITUENT SOLID :A,B: !
PARAMETER G(LIQUID,A;0) 1 0; 10000 N !
PARAMETER G(LIQUID,B;0) 1 0; 10000 N !
PARAMETER G(SOLID,A;0) 1 {-dha!r}+{params["dsA"]!r}*T; 10000 N !
PARAMETER G(SOLID,B;0) 1 {-dhb!r}+{params["dsB"]!r}*T; 10000 N !
PARAMETER L(LIQUID,A,B;0) 1 {params["alphaL"] * 1000!r}; 10000 N !
PARAMETER L(SOLID,A,B;0) 1 {params["alphaS"] * 1000!r}; 10000 N !
""" + gamma(params)


def phase_sets(db, names, xs, T, elements=ELEMENTS):
    """For each X at T: the stable phases as (short name, X_B) pairs, X increasing."""
    a, b = elements["A"], elements["B"]
    eq = equilibrium(db, [a, b, "VA"], names, {v.X(b): xs, v.T: T, v.P: 101325, v.N: 1})
    names = eq.Phase.values.reshape(len(xs), -1)
    amounts = eq.NP.values.reshape(len(xs), -1)
    comps = eq.X.sel(component=b).values.reshape(len(xs), -1)
    out = []
    for row_names, row_np, row_x in zip(names, amounts, comps):
        found = []
        for name, amount, x in zip(row_names, row_np, row_x):
            if not name or not amount > MIN_NP:
                continue
            short = SHORT[str(name)]
            if any(p == short and abs(px - x) < SAME_X for p, px in found):
                continue
            found.append((short, float(x)))
        out.append(sorted(found, key=lambda p: p[1]))
    return out


def exported_elements(text):
    """The element of each component, from the header of an exported database."""
    found = dict(
        (m.group(2), m.group(1))
        for m in re.finditer(r"^\$ Element (\S+) is component ([AB]) ", text, re.M)
    )
    if set(found) != {"A", "B"}:
        sys.exit("the file's header does not name the elements of components A and B")
    return found


def check(system, text=None):
    db = Database(text if text is not None else tdb(system["params"]))
    elements = exported_elements(text) if text is not None else ELEMENTS
    names = phases(system["params"])
    failures = []
    notes = []
    events_ok = 0
    for e in system["eventChecks"]:
        for side in ("below", "above"):

            def agrees(point):
                [got] = phase_sets(db, names, [e["X"]], point["T"], elements)
                return sorted(p for p, _ in got) == sorted(point["phases"]), got

            ok, got = agrees(e[side])
            if ok:
                events_ok += 1
                continue
            label = f"{e['kind']} {e['T']:.3f} K, {side} at X = {e['X']:.4g}"
            wide_ok, _ = agrees(e["wider"][side])
            if wide_ok:
                events_ok += 1
                notes.append(
                    f"{label}: agrees at {abs(e['wider'][side]['T'] - e['T']):g} K, "
                    f"not at {abs(e[side]['T'] - e['T']):g} K (pycalphad gave {got or 'no result'})"
                )
            else:
                want = "+".join(sorted(e[side]["phases"]))
                failures.append(f"{label}: app {want}, pycalphad {got or 'no result'}")
    worst = 0.0
    ties = 0
    for row in system["tieChecks"]:
        if not row["ties"]:
            continue
        mids = [0.5 * (t[0]["X"] + t[1]["X"]) for t in row["ties"]]
        for tie, got in zip(row["ties"], phase_sets(db, names, mids, row["T"], elements)):
            want = [(e["phase"], e["X"]) for e in tie]
            ties += 1
            if [p for p, _ in got] != [p for p, _ in want]:
                failures.append(
                    f"tie line at {row['T']:.1f} K: app {want}, pycalphad {got}"
                )
                continue
            diff = max(abs(g[1] - w[1]) for g, w in zip(got, want))
            worst = max(worst, diff)
            if diff > X_TOL:
                failures.append(f"tie line at {row['T']:.1f} K differs by {diff:.2e} in X")
    return events_ok, 2 * len(system["eventChecks"]), ties, worst, failures, notes


def check_path(system, text=None):
    """H_lat against pycalphad's HM: the points compared, the offset and the worst difference."""
    text = text if text is not None else system["tdb"]
    db = Database(text)
    elements = exported_elements(text)
    a, b = elements["A"], elements["B"]
    names = phases(system["params"])
    failures = []
    rows = []
    for check in system["pathChecks"]:
        Ts = [r["T"] for r in check["rows"]]
        eq = equilibrium(
            db, [a, b, "VA"], names, {v.X(b): check["X0"], v.T: Ts, v.P: 101325, v.N: 1},
            output="HM",
        )
        hm = np.asarray(eq.HM.values).reshape(-1)
        for r, h in zip(check["rows"], hm):
            rows.append((check["X0"], r["T"], h - 1000 * r["Hlat"]))
    diffs = np.array([d for _, _, d in rows])
    finite = diffs[np.isfinite(diffs)]
    if len(finite) < len(diffs):
        failures.append(f"pycalphad gave no result at {len(diffs) - len(finite)} points")
    offset = float(np.median(finite)) if len(finite) else float("nan")
    worst = 0.0
    for X0, T, d in rows:
        dev = abs(d - offset)
        if not np.isfinite(dev):
            continue
        worst = max(worst, dev)
        if dev > H_TOL:
            failures.append(f"X0 = {X0}, {T:.2f} K: HM - H_lat off by {dev:.3g} J/mol")
    return len(finite), offset, worst, failures


def main_path(args):
    extra = ["--system", str(args.tdb.with_suffix(".json").resolve())] if args.tdb else []
    text = args.tdb.read_text(encoding="utf-8") if args.tdb else None
    exported = subprocess.run(
        ["node", str(HERE / "exportSystems.mjs"), "--path", *extra],
        check=True,
        capture_output=True,
        text=True,
        cwd=HERE.parent,
    ).stdout
    systems = json.loads(exported)
    print(f"pycalphad {pycalphad.__version__}, {datetime.date.today().isoformat()}")
    print(f"{'system':<8}{'points':>8}{'offset J/mol':>14}{'max |dH| J/mol':>16}")
    failed = False
    for system in systems:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            n, offset, worst, failures = check_path(system, text)
        print(f"{system['id']:<8}{n:>8}{offset:>14.3g}{worst:>16.2e}")
        for f in failures:
            print(f"    FAIL {f}")
        failed = failed or bool(failures)
    print("all checks pass" if not failed else "some checks FAILED")
    sys.exit(1 if failed else 0)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--tdb", type=pathlib.Path, help="a TDB file exported by the app")
    parser.add_argument(
        "--path", action="store_true", help="check the cooling paths' enthalpies instead"
    )
    args = parser.parse_args()
    if args.path:
        main_path(args)
    extra = []
    text = None
    if args.tdb:
        text = args.tdb.read_text(encoding="utf-8")
        extra = ["--system", str(args.tdb.with_suffix(".json").resolve())]
    exported = subprocess.run(
        ["node", str(HERE / "exportSystems.mjs"), *extra],
        check=True,
        capture_output=True,
        text=True,
        cwd=HERE.parent,
    ).stdout
    systems = json.loads(exported)
    print(f"pycalphad {pycalphad.__version__}, {datetime.date.today().isoformat()}")
    print(f"{'system':<8}{'events':>10}{'tie lines':>11}{'max |dX|':>11}")
    failed = False
    for system in systems:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            ok, total, ties, worst, failures, notes = check(system, text)
        print(f"{system['id']:<8}{f'{ok}/{total}':>10}{ties:>11}{worst:>11.1e}")
        for n in notes:
            print(f"    note {n}")
        for f in failures:
            print(f"    FAIL {f}")
        failed = failed or bool(failures)
    print("all checks pass" if not failed else "some checks FAILED")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    np.seterr(all="ignore")
    main()
