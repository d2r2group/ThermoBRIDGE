// Opening a share link (plan §8 row 19): its system is imported as Import would, and its view, the
// cut and the lever rule's X₀, is set once the system applies, in the Δg^M mode. A link to the α
// mode (§9 phase 18) then enters it at that system, with *Stay on the axes* as the link has it; one
// to the cooling mode (phase 23) enters that mode at the link's cooling point. A link without
// either leaves the α mode for the Δg^M mode and otherwise keeps the mode, so that in the cooling
// mode the new system starts at the window's top.

import type { Store } from "./state";
import { parseLink } from "./systemFile";
import type { SystemPanel } from "./systemPanel";

/** Imports the fragment's system through `panel` and sets its view, or warns about it. */
export function openLink(fragment: string, panel: SystemPanel, store: Store): void {
  const parsed = parseLink(fragment);
  if (!parsed.ok) {
    panel.warn(`Not a ThermoBRIDGE link: ${parsed.problem}.`);
    return;
  }
  const { system, view, alpha, cool } = parsed.value;
  if (store.state.mode === "alpha" || alpha || view) store.setMode("dg");
  if (!panel.importSystem(system)) return;
  if (alpha) {
    store.setMode("alpha");
    store.setAlphaLock(alpha.locked);
    return;
  }
  if (cool) {
    // X₀ first: the cooling mode keeps the cut, which the new system put at the window's top only
    // if the mode was already on. A T outside the window is clamped, as the cut is.
    store.setX0(cool.X0);
    store.setMode("cool");
    store.setCut(cool.T);
    return;
  }
  if (!view) return;
  // A cut outside the window is clamped, as a typed one would be. The lever rule is on exactly
  // when the link carries X₀.
  store.setCut(view.cut);
  if (view.X0 !== undefined) store.setX0(view.X0);
  store.setShowLever(view.X0 !== undefined);
}
