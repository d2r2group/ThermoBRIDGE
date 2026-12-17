import { describe, expect, it } from "vitest";
import { alphaSizes, wideBox } from "../src/ui/alphaLayout";

describe("alphaSizes", () => {
  it("sizes the box beside the diagram as tall as it, its empty column as given", () => {
    // 12 + 359 + 44 px tall; a 415 − 60 px pad, the T_m,B column, two gaps and 210 px.
    expect(wideBox(718, 210)).toEqual({ width: 664, height: 415, side: 355 });
    expect(wideBox(718, 140).width).toBe(594);
  });

  it("narrows the empty column, the units going, before the box leaves the diagram's side", () => {
    // 781 + 8 + 355 + 75 + 24 = 1243 px, then 140 to 210 px of column.
    expect(alphaSizes(1382, 781)).toEqual({ wide: false, box: 781, free: 0 });
    expect(alphaSizes(1383, 781)).toEqual({ wide: true, box: 781, free: 140 });
    expect(alphaSizes(1420, 781)).toEqual({ wide: true, box: 781, free: 177 });
    expect(alphaSizes(1453, 781, 359)).toEqual({ wide: true, box: 781, free: 210 });
  });

  it("grows the diagram once the units fit, until the row is full, the window's height or 888 px", () => {
    // 827 + 8 + 665 = 1500 px.
    expect(alphaSizes(1500, 781)).toEqual({ wide: true, box: 827, free: 210 });
    expect(alphaSizes(1500, 781, 359).box).toBe(781);
    expect(alphaSizes(2400, 781).box).toBe(888);
  });
});
