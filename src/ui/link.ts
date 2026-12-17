// Opening a share link (plan §8 row 19): its system is imported as Import would, and its view, the
// cut and the lever rule's X₀, is set once the system applies, in the Δg^M mode. A link to the α
// mode (§9 phase 18) then enters it at that system, with *Stay on the axes* as the link has it; one
// to the cooling mode (phase 23) enters that mode at the link's cooling point. A link without
// either leaves the α mode for the Δg^M mode and otherwise keeps the mode, so that in the cooling
// mode the new system starts at the window's top. A link whose system does not apply leaves the
// mode as it was and opens Parameters on the issues (B19, plan §13.1). `shareUrl` writes the link
// that Share copies and that a figure export records.

import { snapT } from "./cutDrag";
import { markedPointsOf } from "./diagram/eventMarkers";
import type { State, Store } from "./state";
import { appliedSystem, linkTolerance, parseLink, toLink } from "./systemFile";
import type { SystemPanel } from "./systemPanel";

/** Imports the fragment's system through `panel` and sets its view, or warns about it. */
export function openLink(fragment: string, panel: SystemPanel, store: Store): void {
  const parsed = parseLink(fragment);
  if (!parsed.ok) {
    panel.warn(`Not a ThermoBRIDGE link: ${parsed.problem}.`);
    return;
  }
  const { system, view, alpha, cool } = parsed.value;
  // `importSystem` applies in the Δg^M mode.
  const mode = store.state.mode;
  if (mode === "alpha" || alpha || view) store.setMode("dg");
  if (!panel.importSystem(system)) {
    if (store.state.mode !== mode) {
      // Going back refills the form. Outside the α mode, whose form is locked, the import then
      // fails again, so that the fields show the link's values and their issues.
      store.setMode(mode);
      if (mode !== "alpha") panel.importSystem(system);
      else panel.warn("The link's system does not apply; the α mode keeps its system.");
    }
    panel.open(true);
    return;
  }
  if (alpha) {
    store.setMode("alpha");
    store.setAlphaLock(alpha.locked);
    return;
  }
  if (cool) {
    // X₀ first: the cooling mode keeps the cut, which the new system put at the window's top only
    // if the mode was already on. A T outside the window is clamped, as the cut is. A T the link
    // rounded off a path event goes back onto it (B13), at the start of its arrest.
    store.setX0(cool.X0);
    store.setMode("cool");
    const events = (store.state.cooling?.path.events ?? []).map((e) => e.T);
    store.setCut(snapT(cool.T, events, linkTolerance(cool.T)));
    return;
  }
  if (!view) return;
  // A cut outside the window is clamped, as a typed one would be; one the link rounded off a
  // marked point goes back onto it (B13). The lever rule is on exactly when the link carries X₀.
  const points = markedPointsOf(store.state.diagram.scan.events).map((e) => e.T);
  store.setCut(snapT(view.cut, points, linkTolerance(view.cut)));
  if (view.X0 !== undefined) store.setX0(view.X0);
  store.setShowLever(view.X0 !== undefined);
}

/**
 * The link to `state` on this page: its applied system, then the α mode's lock, the cooling
 * mode's point, or the Δg^M mode's cut and, with the lever rule on, X₀.
 */
export function shareUrl(state: Readonly<State>): string {
  const { mode, cut, showLever, X0, alphaLock } = state;
  const tail =
    mode === "alpha"
      ? { alpha: { locked: alphaLock } }
      : mode === "cool"
        ? { cool: { T: cut, X0 } }
        : showLever
          ? { cut, X0 }
          : { cut };
  return location.href.replace(/#.*$/, "") + toLink(appliedSystem(state), tail);
}
