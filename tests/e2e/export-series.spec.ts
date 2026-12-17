import { STILL, text, exportFigure, measure } from "./exportHelpers";
import { alphaRadio, expect, leverToggle, open, test } from "./fixtures";

// Export figure's series (plan §9 phase 20): the images at each distinct cut, high to low, in the
// α mode through the Δg^M mode's view, and at the size chosen.

test("a series saves the three images at each distinct cut, high to low, and leaves the page", async ({
  page,
}) => {
  await open(page);
  await leverToggle(page).click();
  const cut = await page.locator(".cut-handle").getAttribute("aria-valuenow");
  const before = await page.locator(".phase-diagram svg").screenshot(STILL);
  const sliceBefore = await page.locator(".slice-panel svg").screenshot(STILL);
  const { name, entries } = await exportFigure(page, "SVG", true);
  expect(name).toBe("Eutectic-series.zip");
  // (h): the liquid, L + β, both two-phase fields, the eutectic at 634 K, and α + β.
  const stems = ["01-1350K", "02-1000K", "03-717K", "04-634K", "05-467K"];
  expect(entries.map((e) => e.name)).toEqual([
    ...["both", "diagram", "slice"].flatMap((kind) =>
      stems.map((s) => `Eutectic-${kind}-${s}.svg`),
    ),
    "Eutectic.json",
  ]);
  // The menu counted the cuts the series saves.
  await expect(page.locator(".figure-menu .cuts [role=menuitemradio]").first()).toHaveText(
    `${stems.length} unique cuts`,
  );
  // Each cut's images carry the link to that cut, with X₀ since the lever rule is on.
  const links = entries
    .filter((e) => e.name.startsWith("Eutectic-diagram-"))
    .map((e) => /Link: \S+;T,([\d.]+);X,\.5\./.exec(text(e))?.[1]);
  expect(links.map(Number).map(Math.round)).toEqual([1350, 1000, 717, 634, 467]);
  // The slice panel differs from cut to cut; the page keeps its own cut.
  const slices = entries.filter((e) => e.name.startsWith("Eutectic-slice-")).map(text);
  expect(new Set(slices).size).toBe(stems.length);
  // Each image is as tall as the plots, however far the clipped curves run past the g axis.
  for (const kind of ["both", "diagram", "slice"]) {
    const heights = entries
      .filter((e) => e.name.startsWith(`Eutectic-${kind}-`))
      .map((e) => Number(/<svg[^>]* height="(\d+)"/.exec(text(e))![1]));
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(30);
  }
  await expect(page.locator(".cut-handle")).toHaveAttribute("aria-valuenow", cut!);
  expect(await page.locator(".phase-diagram svg").screenshot(STILL)).toEqual(before);
  // With the lever's marker, which the store draws on its own.
  expect(await page.locator(".slice-panel svg").screenshot(STILL)).toEqual(sliceBefore);
});

test("in the α mode a series runs through the Δg^M mode's view", async ({ page }) => {
  await open(page);
  await alphaRadio(page).check();
  const { name, entries } = await exportFigure(page, "PNG", true);
  expect(name).toMatch(/-series\.zip$/);
  expect(entries.filter((e) => e.name.endsWith(".png"))).toHaveLength(15);
  await expect(page.locator("#app")).toHaveAttribute("data-mode", "alpha");
  await expect(page.locator(".slice-panel svg")).toBeHidden();
});

test("a series exports every cut at the size chosen", async ({ page }) => {
  await open(page);
  const { entries } = await exportFigure(page, "SVG", true, { size: "540 × 270" });
  const images = entries.filter((e) => e.name.endsWith(".svg"));
  expect(images).toHaveLength(15);
  for (const entry of images) {
    expect((await measure(page, text(entry))).plot, entry.name).toEqual({
      width: 540,
      height: 270,
    });
  }
});
