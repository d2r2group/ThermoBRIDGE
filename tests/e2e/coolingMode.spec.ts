import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import {
  coolRadio,
  cutValue,
  dgRadio,
  diagram,
  expect,
  leverToggle,
  menu,
  plotArea,
  setCut,
  setWidth,
  test,
} from "./fixtures";

// The cooling mode (plan §9 phase 23): the toggle's third segment, the path on the diagram with
// its knob and X₀'s triangle, the slider row with Play and Restart, the cooling curve, the logo's
// steps through the path events, Lever greyed out, and the link.

const coolKnob = (page: Page) => page.locator(".path-knob");
const x0Handle = (page: Page) => page.locator(".x0-handle");
const playButton = (page: Page) => page.locator(".cooling-play");
const curve = (page: Page) => page.locator(".cooling-box .cooling-curve");
/** The cooling point's T and X₀, as the knob and the triangle report them. */
const coolT = async (page: Page) => Number(await coolKnob(page).getAttribute("aria-valuenow"));
const coolX0 = async (page: Page) => Number(await x0Handle(page).getAttribute("aria-valuenow"));

/** The page centre of a locator. */
async function centre(el: Locator) {
  const b = (await el.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Drags from `from` by (dx, dy) page px. */
async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
  await page.mouse.up();
}

/** The curve's path length, px: it grows as the point moves down. */
const curveLength = (page: Page) =>
  curve(page).evaluate((el) => (el as SVGPathElement).getTotalLength());

/** Opens (h) with X₀ = 0.3 at T in the cooling mode, by its link. */
async function openCooling(page: Page, T = 700, X0 = 0.3) {
  await page.goto(`./#h;P,${T},${X0}`);
  await expect(page.locator("#app")).toHaveAttribute("data-mode", "cool");
  await expect(coolKnob(page)).toBeVisible();
}

/**
 * Opens the cooling mode as `openCooling` does, with the page's clock faked and then held: from
 * then on its time, and with it Play's frames, moves only by `runFor` and `fastForward`.
 */
async function openCoolingPaused(page: Page, T = 700, X0 = 0.3) {
  const start = new Date("2026-01-01T00:00:00Z").getTime();
  await page.clock.install({ time: start });
  await openCooling(page, T, X0);
  // An hour on, past whatever the page's start set going.
  await page.clock.pauseAt(start + 3_600_000);
}

test("the toggle's third segment opens the mode, and switching back keeps T and X₀", async ({
  page,
}) => {
  await page.goto("./");
  await setCut(page, 700);
  await leverToggle(page).click();
  const range = page.getByRole("slider", { name: "Overall composition X₀, mole fraction of B" });
  await range.first().fill("0.3");
  await coolRadio(page).check();
  await expect(page.locator("#app")).toHaveAttribute("data-mode", "cool");
  await expect(coolRadio(page)).toBeChecked();
  expect(await coolT(page)).toBe(700);
  expect(await coolX0(page)).toBeCloseTo(0.3, 9);
  // The cut, its slider, the lever's knob and the slice panel are hidden; the tie line is drawn.
  await expect(page.locator(".cut-handle")).toBeHidden();
  await expect(page.locator(".cut-input")).toBeHidden();
  await expect(page.locator(".lever-knob")).toBeHidden();
  await expect(page.locator(".slice-panel svg")).toBeHidden();
  await expect(page.locator(".cooling-box svg")).toBeVisible();
  await expect(page.locator(".microstructure")).toBeVisible();
  await expect(page.locator(".cooling-row")).toBeVisible();
  await expect(diagram(page).locator("svg")).toHaveAttribute(
    "aria-label",
    "T-X phase diagram with a cooling path",
  );
  await dgRadio(page).check();
  expect(await cutValue(page)).toBe(700);
  await expect(page.locator(".lever-knob")).toHaveAttribute("aria-valuenow", "0.3");
  await expect(page.locator(".cooling-row")).toBeHidden();
  await expect(page.locator(".microstructure")).toBeHidden();
  await expect(page.locator(".slice-panel svg")).toBeVisible();
});

test("the slider row tops the column, beside the plots or under them, as the cut input", async ({
  page,
}) => {
  for (const width of [1280, 390]) {
    await setWidth(page, width, 900);
    await openCooling(page);
    // The curve and the microstructure, in the slice panel's place at these sizes (phase 24).
    const plots = (await page.locator(".cooling-panels").boundingBox())!;
    const row = (await page.locator(".cooling-row").boundingBox())!;
    const column = (await page.locator(".controls").boundingBox())!;
    await expect(page.locator(".controls > .cooling-row:first-child")).toBeVisible();
    expect(Math.abs(row.y - column.y), `${width}`).toBeLessThan(1);
    if (width === 1280) {
      // Beside the plots, level with the diagram's plot area.
      expect(row.x).toBeGreaterThanOrEqual(plots.x + plots.width);
      const diagram = (await page.locator(".phase-diagram svg").boundingBox())!;
      expect(Math.abs(row.y - diagram.y - 12)).toBeLessThan(1);
    } else {
      expect(row.y).toBeGreaterThanOrEqual(plots.y + plots.height);
      expect(row.y).toBeLessThan(plots.y + plots.height + 20);
    }
  }
});

test("the slider row's number field is as tall as Play and Restart", async ({ page }) => {
  await setWidth(page, 1280, 720);
  await openCooling(page);
  const height = async (selector: string) =>
    (await page.locator(`.cooling-row ${selector}`).boundingBox())!.height;
  const field = await height("input[type=number]");
  expect(field).toBe(44);
  expect(await height(".cooling-play")).toBe(field);
  expect(await height(".cooling-restart")).toBe(field);
});

test("a drag of the line or the knob, in any direction, moves T and leaves X₀", async ({
  page,
}) => {
  await openCooling(page);
  const knob = await centre(coolKnob(page));
  await drag(page, knob, 120, 40);
  const T1 = await coolT(page);
  expect(T1).toBeLessThan(700);
  expect(await coolX0(page)).toBe(0.3);
  // The line itself, well above the knob, dragged up and sideways.
  const frame = await plotArea(diagram(page));
  await drag(page, { x: knob.x, y: frame.y + 30 }, -150, -20);
  expect(await coolT(page)).toBeGreaterThan(T1);
  expect(await coolX0(page)).toBe(0.3);
});

test("X₀'s triangle under the axis moves X₀ only, by a drag or ←→", async ({ page }) => {
  await openCooling(page);
  const frame = await plotArea(diagram(page));
  const from = await centre(x0Handle(page));
  await drag(page, from, 0.2 * frame.width, -15);
  expect(await coolX0(page)).toBeCloseTo(0.5, 2);
  expect(await coolT(page)).toBe(700);
  await x0Handle(page).focus();
  const before = await coolX0(page);
  await page.keyboard.press("ArrowRight");
  expect(await coolX0(page)).toBeCloseTo(before + 0.01, 6);
  await page.keyboard.press("Home");
  expect(await coolX0(page)).toBe(0);
  await expect(page.locator(".cooling-row input[type=number]")).toHaveValue("0.000");
  expect(await coolT(page)).toBe(700);
});

test("keys on the knob move T: ↑↓, Home to the top, End to the bottom; ←→ do nothing", async ({
  page,
}) => {
  await openCooling(page);
  await coolKnob(page).focus();
  await page.keyboard.press("ArrowDown");
  expect(await coolT(page)).toBe(690);
  await page.keyboard.press("ArrowUp");
  expect(await coolT(page)).toBe(700);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  expect(await coolT(page)).toBe(700);
  expect(await coolX0(page)).toBe(0.3);
  await page.keyboard.press("Home");
  expect(await coolT(page)).toBe(1500);
  await page.keyboard.press("End");
  expect(await coolT(page)).toBe(300);
});

test("the logo steps the cooling point down through the path events, then to the top", async ({
  page,
}) => {
  await openCooling(page, 1500);
  const logo = page.locator(".logo button");
  await expect(logo).toHaveAttribute(
    "aria-description",
    /^Move the cooling point to the liquidus, \d+ K$/,
  );
  await logo.click();
  const liquidus = await coolT(page);
  expect(liquidus).toBeLessThan(800);
  expect(liquidus).toBeGreaterThan(634);
  await expect(logo).toHaveAttribute(
    "aria-description",
    /^Move the cooling point to the eutectic, 63\d K$/,
  );
  await logo.click();
  expect(Math.round(await coolT(page))).toBe(634);
  await expect(logo).toHaveAttribute(
    "aria-description",
    "Move the cooling point back to the top of the window",
  );
  await logo.click();
  expect(await coolT(page)).toBe(1500);
});

test("Lever is greyed out, with its reason, and the menu works", async ({ page }) => {
  await openCooling(page);
  await expect(leverToggle(page)).toBeDisabled();
  await expect(page.locator(".lever-box")).toHaveAttribute(
    "title",
    "The tie line is always shown here",
  );
  // A new system puts the point at its window's top and keeps X₀.
  await menu(page).selectOption("k");
  expect(await coolT(page)).toBe(Number(await coolKnob(page).getAttribute("aria-valuemax")));
  expect(await coolX0(page)).toBe(0.3);
  // The tie line (a horizontal line, which has no height to be visible by) only in two phases.
  await expect(page.locator(".lever-tie")).toHaveAttribute("display", "none");
  await coolKnob(page).focus();
  await page.keyboard.press("End");
  await expect(page.locator(".lever-tie")).not.toHaveAttribute("display");
  await expect(page.locator(".lever-fraction")).toHaveCount(2);
});

test("the curve is drawn down to T only, and grows as T falls", async ({ page }) => {
  await openCooling(page, 1500);
  const atTop = await curveLength(page);
  expect(atTop).toBeLessThan(1);
  await setCoolT(page, 700);
  const at700 = await curveLength(page);
  expect(at700).toBeGreaterThan(50);
  await setCoolT(page, 400);
  expect(await curveLength(page)).toBeGreaterThan(at700);
  await expect(page.locator(".cooling-box .arrest-label")).toHaveText("Eutectic arrest, 634 K");
  await expect(page.locator(".cooling-box .curve-tick title").first()).toHaveText(
    /^Liquidus, \d+ K$/,
  );
  await setCoolT(page, 1000);
  expect(await curveLength(page)).toBeLessThan(at700);
  await expect(page.locator(".cooling-box .arrest-label")).toHaveCount(0);
});

/** Moves the cooling point to T with keys: Home, then Page Down and ↓ steps of 100 and 10 K. */
async function setCoolT(page: Page, T: number) {
  await coolKnob(page).focus();
  await page.keyboard.press("Home");
  for (let k = 0; k < Math.floor((1500 - T) / 100); k++) await page.keyboard.press("PageDown");
  for (let k = 0; k < Math.round(((1500 - T) % 100) / 10); k++)
    await page.keyboard.press("ArrowDown");
  expect(await coolT(page)).toBe(T);
}

test("Play reaches the bottom, and a drag, a key or Pause stops it", async ({ page }) => {
  // The page's clock runs as the real one, except where `runFor` hands Play 300 ms of frames at
  // once, which move the point unless Play has stopped.
  await page.clock.install();
  // From 350 K, the rest of the path takes under a second.
  await openCooling(page, 350);
  await playButton(page).click();
  await expect(playButton(page)).toHaveAccessibleName("Pause");
  await expect.poll(() => coolT(page)).toBe(300);
  await expect(playButton(page)).toHaveAccessibleName("Play");

  // From the bottom Play starts at the top again.
  await playButton(page).click();
  await expect.poll(() => coolT(page)).toBeLessThan(1500);
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(playButton(page)).toHaveAccessibleName("Play");
  const paused = await coolT(page);
  await page.clock.runFor(300);
  expect(await coolT(page)).toBe(paused);

  // A key on the knob stops it.
  await playButton(page).click();
  await expect(playButton(page)).toHaveAccessibleName("Pause");
  await coolKnob(page).focus();
  await page.keyboard.press("ArrowUp");
  await expect(playButton(page)).toHaveAccessibleName("Play");

  // So does a drag of the knob.
  await playButton(page).click();
  await expect(playButton(page)).toHaveAccessibleName("Pause");
  await drag(page, await centre(coolKnob(page)), 0, -30);
  await expect(playButton(page)).toHaveAccessibleName("Play");
  const dragged = await coolT(page);
  await page.clock.runFor(300);
  expect(await coolT(page)).toBe(dragged);

  // Restart puts the point at the top without playing.
  await page.getByRole("button", { name: "Restart" }).click();
  expect(await coolT(page)).toBe(1500);
  await expect(playButton(page)).toHaveAccessibleName("Play");
});

test("Play rests at the eutectic arrest, the dot moving along it while T holds", async ({
  page,
}) => {
  // Just above the eutectic (634.15 K) at X₀ = 0.3, whose arrest takes about 1.9 s of the 10 s.
  // The page's clock is held, and Play's frames come only as `runFor` hands them out, so a slow
  // machine cannot carry the point past the arrest.
  await openCoolingPaused(page, 640);
  const dot = page.locator(".cooling-box .cooling-dot");
  await playButton(page).click();
  // One frame at a time, up to 3 s of them, until the point is on the arrest.
  for (let k = 0; k < 180 && Math.abs((await coolT(page)) - 634.154) > 0.005; k++) {
    await page.clock.runFor(16);
  }
  expect(await coolT(page)).toBeCloseTo(634.154, 2);
  const x1 = Number(await dot.getAttribute("cx"));
  const T1 = await coolT(page);
  await page.clock.runFor(300);
  const x2 = Number(await dot.getAttribute("cx"));
  expect(await coolT(page)).toBe(T1);
  expect(x2).toBeGreaterThan(x1);
  await page.getByRole("button", { name: "Pause" }).click();
});

test("a frame long after the last, as on a tab's return, moves Play one capped step only", async ({
  page,
}) => {
  await openCoolingPaused(page, 1500);
  /** How far along the curve the point is, as a share of the curve's duration. */
  const along = () =>
    page.locator(".cooling-box .cooling-dot").evaluate((dot) => {
      const frame = dot.parentElement!.querySelector<SVGGraphicsElement>(".frame")!;
      return Number(dot.getAttribute("cx")) / frame.getBBox().width;
    });
  await playButton(page).click();
  // About ten ordinary frames, 1.6 % of the 10 s path.
  await page.clock.runFor(160);
  const before = await along();
  expect(before).toBeGreaterThan(0.01);
  // One frame 20 s after the last: Play counts at most 100 ms of it, 1 % of the path.
  await page.clock.fastForward(20_000);
  const after = await along();
  expect(after).toBeGreaterThan(before);
  expect(after - before).toBeLessThanOrEqual(0.01 + 1e-9);
  await expect(playButton(page)).toHaveAccessibleName("Pause");
  expect(await coolT(page)).toBeGreaterThan(300);
});

test("c1 opens in the mode at X₀ = X_c, with one arrest at its melting point", async ({ page }) => {
  await page.goto("./");
  await coolRadio(page).check();
  await menu(page).selectOption("c1");
  expect(await coolX0(page)).toBe(0.5);
  await setCoolT(page, 300);
  await expect(page.locator(".cooling-box .arrest-label")).toHaveCount(1);
  await expect(page.locator(".cooling-box .arrest-label")).toHaveText(/^Maximum arrest, \d+ K$/);
});

test("Share writes the cooling link, which opens the mode at that point", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openCooling(page, 700, 0.3);
  await page.getByRole("button", { name: "Share" }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/#h;P,700,\.3$/);
  await dgRadio(page).check();
  await page.goto(link.replace(/^.*#/, "./#").replace("700", "650"));
  await expect(page.locator("#app")).toHaveAttribute("data-mode", "cool");
  expect(await coolT(page)).toBe(650);
});

test("axe finds no violations in the cooling mode", async ({ page }) => {
  await openCooling(page, 400);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
