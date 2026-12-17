// The value rows the modes share (ui/valueInput.ts, plan §13.2 CR5): the label, range and number
// field, the write-back after a typed value, the guard while the field is in use, and `onHold`.
// The unit tests run without a DOM, so a few fake elements stand in for the page.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createValueInput, onHold } from "../src/ui/valueInput";

type Listener = (event: { type: string }) => void;

/** An element with the properties and events the rows use. */
class FakeElement {
  children: FakeElement[] = [];
  attrs = new Map<string, string>();
  listeners = new Map<string, Listener[]>();
  className = "";
  id = "";
  type = "";
  step = "";
  min = "";
  max = "";
  value = "";
  name = "";
  inputMode = "";
  innerHTML = "";
  htmlFor = "";
  constructor(readonly tagName: string) {}
  get valueAsNumber() {
    return this.value.trim() === "" ? NaN : Number(this.value);
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  append(...els: FakeElement[]) {
    this.children.push(...els);
  }
  addEventListener(type: string, fn: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(type: string, fn: Listener) {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((f) => f !== fn),
    );
  }
  fire(type: string) {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn({ type });
  }
}

let doc: { createElement: (tag: string) => FakeElement; activeElement: FakeElement | null };
let win: FakeElement;
beforeEach(() => {
  doc = { createElement: (tag) => new FakeElement(tag), activeElement: null };
  win = new FakeElement("window");
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", win);
});
afterEach(() => vi.unstubAllGlobals());

/** A row from 0 to 10 whose store clamps into [0, 10] and rounds to 0.5. */
function row(rangeStep: number | "any" | null = "any") {
  let value: number | null = 2;
  const applied: number[] = [];
  const container = new FakeElement("div");
  const input = createValueInput(container as unknown as HTMLElement, {
    label: "<i>T</i>",
    ariaLabel: "Temperature",
    idPrefix: "t-range",
    min: 0,
    max: () => 10,
    rangeStep,
    numberStep: "any",
    format: (v) => v.toFixed(1),
    spoken: (v) => `${v} K`,
    read: () => value,
    apply: (v) => {
      applied.push(v);
      value = Math.round(Math.min(10, Math.max(0, v)) * 2) / 2;
    },
  });
  const fake = (el: unknown) => el as FakeElement;
  return {
    container,
    input,
    label: fake(input.label),
    range: fake(input.range),
    number: fake(input.number),
    applied,
    set: (v: number | null) => (value = v),
  };
}

describe("createValueInput", () => {
  it("appends a label for the range, the range and the field, and shows the value", () => {
    const { container, label, range, number } = row();
    expect(container.children).toEqual([label, range, number]);
    expect(label.innerHTML).toBe("<i>T</i>");
    expect(range.id).toMatch(/^t-range-\d+$/);
    expect(label.htmlFor).toBe(range.id);
    expect(range.getAttribute("aria-label")).toBe("Temperature");
    expect(number.getAttribute("aria-label")).toBe("Temperature, typed value");
    expect([range.min, range.max, number.min, number.max]).toEqual(["0", "10", "0", "10"]);
    expect(range.value).toBe("2");
    expect(range.getAttribute("aria-valuetext")).toBe("2 K");
    expect(number.value).toBe("2.0");
  });

  it("applies the range on each input", () => {
    const { range, applied } = row();
    range.value = "7.25";
    range.fire("input");
    expect(applied).toEqual([7.25]);
  });

  it("keeps a typed value that is taken as it is, and shows one that changed as it became", () => {
    const { number, applied } = row();
    number.value = "3.50";
    number.fire("change");
    expect(number.value).toBe("3.50");
    number.value = "12";
    number.fire("change");
    expect(number.value).toBe("10.0");
    // Not a number: nothing is applied, and the value shows again.
    number.value = "";
    number.fire("change");
    expect(number.value).toBe("10.0");
    expect(applied).toEqual([3.5, 12]);
  });

  it("leaves the field alone while it is in use, but not the range", () => {
    const r = row();
    r.number.value = "4.";
    doc.activeElement = r.number;
    r.set(6);
    r.input.sync();
    expect(r.number.value).toBe("4.");
    expect(r.range.value).toBe("6");
    doc.activeElement = null;
    r.input.sync();
    expect(r.number.value).toBe("6.0");
  });

  it("without a range, wraps its text and the field in the label, which the field is named by", () => {
    const r = row(null);
    expect(r.input.range).toBeNull();
    expect(r.container.children).toEqual([r.label]);
    expect(r.label.children.map((c) => c.tagName)).toEqual(["span", "input"]);
    expect(r.number.getAttribute("aria-label")).toBe("Temperature");
    // A hidden row has no value.
    r.set(null);
    r.input.sync();
    expect(r.number.value).toBe("");
  });
});

describe("onHold", () => {
  it("holds from a press until a release anywhere, once", () => {
    const el = new FakeElement("input");
    const calls: boolean[] = [];
    onHold(el as unknown as HTMLElement, (held) => calls.push(held));
    el.fire("pointerdown");
    expect(calls).toEqual([true]);
    win.fire("pointercancel");
    win.fire("pointerup");
    expect(calls).toEqual([true, false]);
    expect(win.listeners.get("pointerup")).toEqual([]);
  });
});
