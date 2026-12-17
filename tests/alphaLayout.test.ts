import { describe, expect, it } from "vitest";
import { alphaSizes, wideBox } from "../src/ui/alphaLayout";
import { coolingSizes } from "../src/ui/coolingLayout";
import { WIDE_MAX, widestBox } from "../src/ui/geometry";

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

describe("widestBox", () => {
  it("finds the widest width that fits, from the box up to the cap", () => {
    expect(widestBox(100, (w) => w <= 500)).toBe(500);
    expect(widestBox(100, () => true)).toBe(WIDE_MAX);
    expect(widestBox(100, () => true, 300)).toBe(300);
  });

  it("never goes below the box, even where the box itself does not fit", () => {
    expect(widestBox(600, (w) => w <= 500)).toBe(600);
    expect(widestBox(1000, () => true)).toBe(1000);
  });

  it("lets both modes grow the diagram to the measured --plots-max (B25 h)", () => {
    // At a 20 px root font 55.5rem is 1110 px.
    expect(alphaSizes(2400, 781, Infinity, 1110).box).toBe(1110);
    expect(coolingSizes(2400, 601, Infinity, 1110).box).toBe(1110);
  });
});
