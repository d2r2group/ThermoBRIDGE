// The shared e2e setup: every spec imports `test` and `expect` from here instead of
// "@playwright/test", so each test fails on any page error or console error, and the locators that
// several specs need are written once.

import { test as base, expect, type Locator, type Page } from "@playwright/test";

export { expect };

/**
 * Playwright's `test`, with every page's uncaught errors and console errors collected and required
 * to be none when the test ends. They are collected on the context, so pages a test opens besides
 * `page` count too. Console warnings are not errors.
 */
export const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [
    async ({ context }, use) => {
      const seen: string[] = [];
      context.on("weberror", (err) => seen.push(err.error().message));
      context.on("console", (msg) => {
        if (msg.type() === "error") seen.push(msg.text());
      });
      await use(seen);
      expect(seen, "page and console errors").toEqual([]);
    },
    { auto: true },
  ],
});

// The diagram and the cut.

export const diagram = (page: Page) => page.locator(".phase-diagram");
export const slicePanel = (page: Page) => page.locator(".slice-panel");
/** The draggable handle on the cut line; the side column has a range slider of its own. */
export const handle = (page: Page) => page.locator(".cut-handle");
/** The cut temperature T*, K, as the handle reports it. */
export const cutValue = async (page: Page) =>
  Number(await handle(page).getAttribute("aria-valuenow"));

/** Types `T` into the cut's number field and applies it with Enter. */
export async function setCut(page: Page, T: number) {
  const number = page.getByRole("spinbutton", { name: /Cut temperature.*typed value/ });
  await number.fill(String(T));
  await number.press("Enter");
}

/** A plot's area in page pixels; a locator's bounding box would take in the frame's stroke. */
export const plotArea = (plot: Locator) =>
  plot.locator(".frame").evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);

/** The page x of each element's centre, left to right. */
export async function centresX(items: Locator): Promise<number[]> {
  const boxes = await Promise.all((await items.all()).map((el) => el.boundingBox()));
  return boxes.map((b) => b!.x + b!.width / 2).sort((a, b) => a - b);
}

// The lever rule.

export const leverToggle = (page: Page) => page.getByRole("button", { name: "Lever rule" });
export const knob = (page: Page) => page.locator(".lever-knob");
/** The overall composition X₀, as the knob reports it. */
export const X0 = async (page: Page) => Number(await knob(page).getAttribute("aria-valuenow"));

// The System menu and the Parameters panel.

export const menu = (page: Page) => page.getByRole("combobox", { name: "System" });
export const field = (page: Page, name: string) =>
  page.locator(`.parameters input[name="${name}"]`);
export const applyButton = (page: Page) => page.getByRole("button", { name: "Apply" });
export const autoBox = (page: Page) => page.getByRole("checkbox", { name: "Automatic window" });
/** The Parameters panel's list of validation issues, or its one-line warning. */
export const warning = (page: Page) => page.locator(".validation");
/** Every stable boundary's path, which changes with the system. */
export const boundaries = (page: Page) =>
  page
    .locator(".phase-diagram path.boundary.stable")
    .evaluateAll((els) => els.map((el) => el.getAttribute("d")));

/**
 * Sets the viewport's width, and its height where a test needs one (a short window, a phone);
 * otherwise it keeps the height, the config's unless a test changed it.
 */
export async function setWidth(page: Page, width: number, height = page.viewportSize()!.height) {
  await page.setViewportSize({ width, height });
}

// Opening the page.

/** Opens the page, at `hash` if given, and waits for the diagram. */
export async function open(page: Page, hash = "") {
  await page.goto(`./${hash}`);
  await expect(page.locator(".phase-diagram svg")).toBeVisible();
}

/** Opens the Parameters panel and waits for its fields. */
export async function openPanel(page: Page) {
  await page.locator(".parameters summary").click();
  await expect(field(page, "alphaL")).toBeVisible();
}

/** Records what Share copies in `window.copied`, with `navigator.share` taken away. */
export async function stubClipboard(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { copied: string[] };
    w.copied = [];
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (text: string) => void w.copied.push(text) },
    });
  });
}

// The modes.

export const dgRadio = (page: Page) => page.getByRole("radio", { name: "Delta g M" });
export const alphaRadio = (page: Page) => page.getByRole("radio", { name: "Alpha" });
export const coolRadio = (page: Page) => page.getByRole("radio", { name: "Cooling" });

// The α mode's pad.

/** The α pad's knob; `knob` is the lever's. */
export const alphaKnob = (page: Page) => page.locator(".alpha-knob");
export const pad = (page: Page) => page.locator(".alpha-pad svg");
export const slider = (page: Page) => page.getByRole("slider", { name: /T_m,B/ });
export const lock = (page: Page) => page.getByRole("checkbox", { name: "Stay on the axes" });

/**
 * Opens the page at `hash`, if given, in the α mode: by the Alpha radio unless the link (`;A`)
 * opens the mode itself.
 */
export async function openAlpha(page: Page, hash = "") {
  await open(page, hash);
  if (!hash.includes(";A")) await alphaRadio(page).check();
  await expect(alphaKnob(page)).toBeVisible();
}

// Touch.

/**
 * Drags one finger from (x, y) by (dx, dy), in `steps` moves, through real touch events. With
 * `hold`, the finger holds still before it lifts, so the drag does not end in a fling (as in
 * pTerrain's tests).
 */
export async function touchDrag(
  page: Page,
  x: number,
  y: number,
  dx: number,
  dy: number,
  { steps = 6, hold = false }: { steps?: number; hold?: boolean } = {},
) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", t: number) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x: x + dx * t, y: y + dy * t, id: 1 }],
    });
  await touch("touchStart", 0);
  for (let k = 1; k <= steps; k++) await touch("touchMove", k / steps);
  if (hold) {
    // Chromium takes a pointer as stopped once it has not moved for 40 ms. Each move is
    // dispatched before `send` returns, so the page's clock now is no earlier than the last move.
    const lastMove = await page.evaluate(() => performance.now());
    await expect
      .poll(() => page.evaluate((t) => performance.now() - t, lastMove), { intervals: [20] })
      .toBeGreaterThan(40);
    await touch("touchMove", 1);
  }
  await touch("touchEnd", 1);
  await cdp.detach();
}
