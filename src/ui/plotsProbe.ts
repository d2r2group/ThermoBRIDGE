// The probes the cooling and α modes measure to place their panels beside the diagram
// (modeLayout.ts): the plots' width alone (--plots-width, which depends on the window's height as
// well as its width), the room for one plot area's height, and the widest the plots go
// (--plots-max, in rem, so it follows the root font size) (styles/layout.css `.plots-probe`).
// Made once per row, and shared.

export interface PlotsProbes {
  /** As wide as the plots alone. */
  probe: HTMLElement;
  /** As tall as the tallest plot area that keeps the diagram in view, without a slider row. */
  room: HTMLElement;
  /** As wide as the widest the plots go. */
  max: HTMLElement;
}

const made = new WeakMap<HTMLElement, PlotsProbes>();

/** The probes in `row`, appended to it the first time. */
export function plotsProbes(row: HTMLElement): PlotsProbes {
  let probes = made.get(row);
  if (probes) return probes;
  const make = (cls: string) => {
    const el = document.createElement("div");
    el.className = cls;
    el.setAttribute("aria-hidden", "true");
    return el;
  };
  const probe = make("plots-probe");
  const room = make("plots-probe room");
  const max = make("plots-probe max");
  row.append(probe, room, max);
  probes = { probe, room, max };
  made.set(row, probes);
  return probes;
}
