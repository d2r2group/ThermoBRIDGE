// The lever rule's controls (plan §4 items 5–7): the Lever toggle in the main row and the readout
// in the side column with X₀'s slider and number field. The diagram's lever layer
// (diagram/leverLayer.ts) draws the knob and the tie line, and the slice panel the mixture's point.
// The cooling mode (§9 phase 23) always draws the tie line, so it greys out the toggle and hides
// the readout, whose X₀ is in its own slider row (coolingControls.ts).

import { greyIn } from "./buttons";
import { MODE_INFO } from "./modes";
import { appendHtmlName } from "./compoundText";
import { BALANCE, icon } from "./icons";
import { leverOf, leverRows } from "./leverText";
import type { Store } from "./state";
import { createX0Input } from "./valueInput";

/**
 * The Lever toggle button of the main row (plan §4 item 5), with a balance and "Lever", in a box
 * that carries its tooltip while the α or the cooling mode greys it out (§9 phases 16 and 23).
 */
export function createLeverToggle(container: HTMLElement, store: Store): void {
  const box = document.createElement("div");
  box.className = "lever-box";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "lever-toggle btn";
  const label = document.createElement("span");
  label.className = "label";
  label.textContent = "Lever";
  button.innerHTML = icon(BALANCE);
  button.append(label);
  // The label is hidden on a phone, where the icon alone fits, so the name is set on the button.
  button.setAttribute("aria-label", "Lever rule");
  button.addEventListener("click", () => store.setShowLever(!store.state.showLever));
  box.append(button);
  container.append(box);

  const sync = () => {
    const { showLever, mode } = store.state;
    button.setAttribute("aria-pressed", String(showLever));
    const title = "Show or hide the lever rule at an overall composition on the cut";
    greyIn(button, box, title, MODE_INFO[mode].greyed.lever);
  };
  sync();
  store.watch(["showLever", "mode"], sync);
}

/** Appends "X" with a subscript `sub` in italic to `parent`, as the axis labels write it. */
function appendX(parent: HTMLElement, sub: string): void {
  const x = document.createElement("i");
  x.textContent = "X";
  const s = document.createElement("sub");
  s.textContent = sub;
  parent.append(x, s);
}

/**
 * The lever readout in the side column (plan §4 item 6), shown while the lever rule is on: X₀ with
 * a slider and number field as T* has (controls.ts), and the phases with their compositions and
 * shares.
 */
export function createLeverReadout(container: HTMLElement, store: Store): void {
  const root = document.createElement("section");
  root.className = "lever-readout";
  root.setAttribute("aria-label", "Lever rule");
  const input = document.createElement("div");
  input.className = "x0-input";
  const x0 = createX0Input(input, store, { idPrefix: "x0-range" });
  const list = document.createElement("ul");
  list.className = "lever-phases";
  const note = document.createElement("p");
  note.className = "lever-note";
  note.textContent = "At the invariant the fractions are not fixed.";
  root.append(input, list, note);
  container.append(root);

  const sync = () => {
    const state = store.state;
    // The α and cooling modes hide it (styles/layout.css); it is not filled in there.
    root.hidden = !state.showLever;
    if (root.hidden || MODE_INFO[state.mode].lever !== "toggle") return;
    x0.sync();
    const l = leverOf(state);
    list.replaceChildren(
      ...leverRows(l).map((row) => {
        const item = document.createElement("li");
        const name = document.createElement("span");
        name.className = "lever-phase";
        appendHtmlName(name, row.name, state.diagram.naming.compound);
        item.append(name);
        if (l.kind !== "single") {
          item.append(", ");
          appendX(item, "B");
          item.append(` = ${row.X}`);
        }
        if (row.share !== null) item.append(`: ${row.share}`);
        return item;
      }),
    );
    note.hidden = l.kind !== "invariant";
  };
  sync();
  store.watch(["showLever", "mode", "X0", "atCut", "diagram"], sync);
}
