// The two probes the cooling and α modes measure to place their panels beside the diagram
// (coolingLayout.ts, alphaLayout.ts): the plots' width alone (--plots-width, which depends on the
// window's height as well as its width) and the room for one plot area's height
// (styles/layout.css `.plots-probe`). Made once per row, and shared.

export interface PlotsProbes {
  /** As wide as the plots alone. */
  probe: HTMLElement;
  /** As tall as the tallest plot area that keeps the diagram and the cooling slider row in view. */
  room: HTMLElement;
}

const made = new WeakMap<HTMLElement, PlotsProbes>();

/** The probes in `row`, appended to it the first time. */
export function plotsProbes(row: HTMLElement): PlotsProbes {
  let probes = made.get(row);
  if (probes) return probes;
  const probe = document.createElement("div");
  probe.className = "plots-probe";
  const room = document.createElement("div");
  room.className = "plots-probe room";
  for (const el of [probe, room]) el.setAttribute("aria-hidden", "true");
  row.append(probe, room);
  probes = { probe, room };
  made.set(row, probes);
  return probes;
}
