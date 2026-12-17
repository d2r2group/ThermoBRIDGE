// The shared DOM helpers (ui/dom.ts, plan §13.2 CR4): page-unique ids, and the repaint on a change
// of screen density.

import { afterEach, describe, expect, it, vi } from "vitest";
import { onResolutionChange, uniqueId } from "../src/ui/dom";

describe("uniqueId", () => {
  it("numbers every id from one counter, whatever its prefix", () => {
    const [a, b, c] = [uniqueId("cut-range"), uniqueId("mode"), uniqueId("cut-range")];
    expect(a).toMatch(/^cut-range-\d+$/);
    expect(new Set([a, b, c]).size).toBe(3);
    const n = (id: string) => Number(id.split("-").at(-1));
    expect(n(b)).toBe(n(a) + 1);
    expect(n(c)).toBe(n(a) + 2);
  });
});

describe("onResolutionChange (B25 e)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("calls back on each change of devicePixelRatio, with a query for the new ratio each time", () => {
    const queries: { media: string; fire: () => void }[] = [];
    vi.stubGlobal("devicePixelRatio", 1);
    vi.stubGlobal("matchMedia", (media: string) => ({
      addEventListener: (_: string, run: () => void) => queries.push({ media, fire: run }),
    }));
    const calls: number[] = [];
    onResolutionChange(() => calls.push(devicePixelRatio));
    expect(queries.map((q) => q.media)).toEqual(["(resolution: 1dppx)"]);
    vi.stubGlobal("devicePixelRatio", 2);
    queries[0]!.fire();
    vi.stubGlobal("devicePixelRatio", 1.5);
    queries[1]!.fire();
    expect(calls).toEqual([2, 1.5]);
    expect(queries.map((q) => q.media)).toEqual([
      "(resolution: 1dppx)",
      "(resolution: 2dppx)",
      "(resolution: 1.5dppx)",
    ]);
  });
});
