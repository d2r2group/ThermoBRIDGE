import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { unzip } from "../zipReader";
import { expect, test } from "./fixtures";

// The cooling mode's microstructure, layout and export (plan §9 phase 24): the schematic at chosen
// points of (h), of a peritectic and of c1 at X₀ = X_c; the panels beside the diagram, side by
// side under it or stacked, by width; the figure export in the mode, at the cooling point and as a
// series; axe in each layout.

const micro = (page: Page) => page.locator(".microstructure");
const keyLines = (page: Page) => micro(page).locator(".micro-key text");
const kinds = (page: Page) =>
  micro(page)
    .locator(".micro-piece")
    .evaluateAll((els) => [...new Set(els.map((el) => el.getAttribute("data-kind")))]);

/** Opens `system` in the cooling mode at T and X₀, by its link. */
async function openAt(page: Page, system: string, T: number, X0: number) {
  await page.goto(`./#${system};P,${T},${X0}`);
  await expect(page.locator("#app")).toHaveAttribute("data-mode", "cool");
  await expect(micro(page)).toBeVisible();
}

test("(h) at X₀ = 0.3: all liquid, then primary α in the liquid, then in the eutectic", async ({
  page,
}) => {
  await openAt(page, "h", 1400, 0.3);
  await expect(keyLines(page)).toHaveText(["liquid 100\u00a0%"]);
  expect(await kinds(page)).toEqual(["liquid"]);
  await expect(micro(page)).toHaveAttribute(
    "aria-label",
    "Microstructure at 1400.0 K: liquid 100\u00a0%",
  );

  await openAt(page, "h", 639, 0.3);
  // In the order they formed.
  await expect(keyLines(page)).toHaveText([/^liquid 9\d\u00a0%$/, /^primary α \d\u00a0%$/]);
  expect(await kinds(page)).toEqual(["primary", "liquid"]);

  await openAt(page, "h", 600, 0.3);
  await expect(keyLines(page)).toHaveText([
    /^primary α \d\u00a0%$/,
    /^eutectic \(α \+ β\) 9\d\u00a0%$/,
    /^β precipitates <\u00a01\u00a0%$/,
  ]);
  expect(await kinds(page)).toEqual(["primary", "precipitates", "colony"]);
  // The colony's lamellae are patterns of α and β, 4 px apart.
  const pattern = micro(page).locator("pattern").first();
  await expect(pattern).toHaveAttribute("width", "4");
  await expect(pattern.locator("rect")).toHaveCount(2);
});

test("a peritectic's α grows as a shell on the primary β", async ({ page }) => {
  // p1 at X₀ = 0.5, B melting 1600 K above A: primary β from 1612 K, the peritectic at 846 K.
  await openAt(page, "p1", 1000, 0.5);
  expect(await kinds(page)).toEqual(["primary", "liquid"]);
  await openAt(page, "p1", 800, 0.5);
  await expect(keyLines(page)).toHaveText(["primary β 50\u00a0%", "α shell 50\u00a0%"]);
  expect(await kinds(page)).toEqual(["primary", "shell"]);
});

test("c1 at X₀ = X_c freezes at once into grains of the compound", async ({ page }) => {
  await openAt(page, "c1", 1100, 0.5);
  await expect(keyLines(page)).toHaveText(["liquid 100\u00a0%"]);
  await openAt(page, "c1", 1000, 0.5);
  await expect(keyLines(page)).toHaveText(["primary AB 100\u00a0%"]);
  expect(await kinds(page)).toEqual(["primary"]);
});

test("the grains hold still while T moves, and change with X₀", async ({ page }) => {
  await openAt(page, "h", 600, 0.3);
  const grains = () =>
    micro(page).locator(".micro-piece[data-kind=primary]").first().getAttribute("d");
  const at600 = await grains();
  await page.locator(".path-knob").focus();
  await page.keyboard.press("ArrowDown");
  await expect(micro(page)).not.toHaveAttribute("aria-label", /at 600\.0 K/);
  // The primary α shrinks about the same seeds: the same number of grains.
  const count = (d: string | null) => (d ?? "").split("M").length;
  expect(count(await grains())).toBe(count(at600));
  await page.locator(".cooling-row input[type=number]").fill("0.25");
  await page.locator(".cooling-row input[type=number]").press("Enter");
  await expect.poll(grains).not.toBe(at600);
});

/** The boxes of the diagram, the curve, the microstructure, the slider row and the column. */
async function boxes(page: Page) {
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
  return {
    diagram: await box(".phase-diagram svg"),
    curve: await box(".cooling-box svg"),
    micro: await box(".microstructure"),
    row: await box(".cooling-row"),
    column: await box(".controls"),
  };
}

for (const { width, height, layout } of [
  { width: 1280, height: 720, layout: "wide" },
  { width: 1024, height: 768, layout: "split" },
  { width: 390, height: 844, layout: "split" },
  { width: 280, height: 700, layout: "stacked" },
]) {
  test(`at ${width} × ${height} the panels are ${layout}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openAt(page, "h", 600, 0.3);
    await expect(page.locator(".layout")).toHaveAttribute("data-cooling", layout);
    const b = await boxes(page);
    const below = (a: { y: number; height: number }, z: { y: number }) =>
      expect(z.y).toBeGreaterThanOrEqual(a.y + a.height - 1);
    if (layout === "wide") {
      // The curve right of the diagram, on its plot height, then the square as tall.
      expect(b.curve.x).toBeGreaterThanOrEqual(b.diagram.x + b.diagram.width);
      expect(b.micro.x).toBeGreaterThanOrEqual(b.curve.x + b.curve.width);
      expect(b.curve.y).toBe(b.diagram.y);
      expect(b.curve.height).toBe(b.diagram.height);
      const plotHeight = await page
        .locator(".microstructure .micro-frame")
        .evaluate((el) => (el as SVGRectElement).height.baseVal.value);
      expect(plotHeight).toBe(b.diagram.height - 12 - 44);
      below(b.diagram, b.row);
      below(b.row, b.column);
    } else if (layout === "split") {
      below(b.diagram, b.curve);
      expect(b.micro.y).toBe(b.curve.y);
      expect(b.micro.x).toBeGreaterThanOrEqual(b.curve.x + b.curve.width - 1);
      below(b.micro, b.row);
    } else {
      below(b.diagram, b.curve);
      below(b.curve, b.micro);
      below(b.micro, b.row);
    }
    // Nothing scrolls sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    const results = await new AxeBuilder({ page }).include("#app").analyze();
    expect(results.violations).toEqual([]);
  });
}

/** Exports the figure in SVG, as a series or at the current cut, and unzips it. */
async function exportSvg(page: Page, series: boolean) {
  await page.getByRole("button", { name: "Figure" }).click();
  await page
    .getByRole("menuitemradio", { name: series ? / unique cuts?$/ : /^Current cut/ })
    .click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "SVG" }).click(),
  ]);
  const bytes = new Uint8Array(await readFile((await download.path())!));
  return { name: download.suggestedFilename(), entries: unzip(bytes) };
}

const text = (data: Uint8Array) => new TextDecoder().decode(data);

test("the figure export saves the diagram, the curve and the microstructure at T", async ({
  page,
}) => {
  await openAt(page, "h", 600, 0.3);
  const before = await micro(page).getAttribute("aria-label");
  const { name, entries } = await exportSvg(page, false);
  expect(name).toBe("Eutectic.zip");
  expect(entries.map((e) => e.name)).toEqual([
    "Eutectic.svg",
    "Eutectic-diagram.svg",
    "Eutectic-curve.svg",
    "Eutectic-microstructure.svg",
    "Eutectic.json",
  ]);
  const [whole, diagram, curve, square] = entries.map((e) => text(e.data));
  // Each carries the cooling link; the whole figure holds the three side by side.
  for (const svg of [whole, diagram, curve, square]) expect(svg).toContain(";P,600,.3.");
  const width = (svg: string) => Number(/<svg[^>]* width="(\d+)"/.exec(svg)![1]);
  expect(width(whole!)).toBeGreaterThan(width(diagram!) + width(curve!) + width(square!) - 60);
  expect(square).toContain("eutectic (α + β)");
  expect(square).toContain("<pattern");
  expect(curve).toContain("Eutectic arrest, 634 K");
  // No knob, hit band or hover band; X₀'s triangle stays.
  expect(diagram).not.toMatch(/stroke-width="44"/);
  // The page is as it was.
  await expect(micro(page)).toHaveAttribute("aria-label", before!);
  await expect(page.locator(".layout")).toHaveAttribute("data-cooling", /./);
});

test("a series in the mode cuts 1 K below each path event and at the bottom", async ({ page }) => {
  await openAt(page, "h", 600, 0.3);
  const { name, entries } = await exportSvg(page, true);
  expect(name).toBe("Eutectic-series.zip");
  // (h) at X₀ = 0.3: the liquidus at 644 K, the eutectic at 634 K, and the window's bottom.
  const stems = ["01-643K", "02-633K", "03-300K"];
  expect(entries.map((e) => e.name)).toEqual([
    ...["all", "diagram", "curve", "microstructure"].flatMap((kind) =>
      stems.map((s) => `Eutectic-${kind}-${s}.svg`),
    ),
    "Eutectic.json",
  ]);
  await expect(page.locator(".figure-menu .cuts [role=menuitemradio]").first()).toHaveText(
    "3 unique cuts",
  );
  const squares = entries.filter((e) => e.name.startsWith("Eutectic-microstructure-"));
  expect(text(squares[0]!.data)).toContain("liquid");
  expect(text(squares[1]!.data)).toContain("eutectic (α + β)");
  // The page keeps its cooling point.
  await expect(page.locator(".path-knob")).toHaveAttribute("aria-valuenow", "600");
});
