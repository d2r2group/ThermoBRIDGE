// The labelled icon buttons of the Parameters panel, the export row and the main row (Import,
// Export, Export TDB, Export figure(s), Share), and the greying out of a control that a mode does
// not use.

import { icon } from "./icons";

/** Gives `button` an icon and a text label; the label alone names it, the icon is hidden. */
export function setLabel(button: HTMLButtonElement, body: string, text: string): void {
  const label = document.createElement("span");
  label.textContent = text;
  button.innerHTML = icon(body, 16);
  button.append(label);
}

/** Logs a failure of an async listener, whose returned promise the browser drops. */
export function report(err: unknown): void {
  console.error("ThermoBRIDGE:", err);
}

/**
 * Greys out `control` where the mode gives a reason `why`, with that tooltip on `wrapper` (a
 * disabled control gets no pointer events, so its own `title` does not show in every browser), and
 * gives it `title` otherwise (plan §9 phases 16 and 23, modes.ts `greyed`).
 */
export function greyIn(
  control: HTMLButtonElement | HTMLSelectElement,
  wrapper: HTMLElement,
  title: string,
  why: string | undefined,
): void {
  control.disabled = why !== undefined;
  control.title = why === undefined ? title : "";
  wrapper.title = why ?? "";
}
