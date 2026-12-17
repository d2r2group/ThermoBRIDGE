import type { Browser, Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { scan } from "../../src/physics/events";
import { preset } from "../../src/physics/presets";
import {
  figureButton,
  STILL,
  BOUND,
  text,
  exportTdb,
  type SizeText,
  exportFigure,
  measure,
  pngSize,
  pngPhys,
  svgSize,
} from "./exportHelpers";
import { alphaRadio, dgRadio, expect, leverToggle, open, test } from "./fixtures";

// Export figure (plan §9 phases 20–21): the ZIP of images at the current cut, their contents and
// sizes, the light theme, the α mode, which exports its system as the Δg^M mode would show it, the
// vector fields, the fixed plot sizes and the PNG's DPI.

test("Figure saves three SVG images and the JSON file, each standing alone", async ({ page }) => {
  for (const hash of ["", "#c1"]) {
    await open(page, hash);
    await leverToggle(page).click();
    const { entries } = await exportFigure(page, "SVG");
    const base = entries.at(-1)!.name.replace(/\.json$/, "");
    expect(entries.map((e) => e.name)).toEqual([
      `${base}.svg`,
      `${base}-diagram.svg`,
      `${base}-slice.svg`,
      `${base}.json`,
    ]);
    const [whole, diagram, slice] = entries.slice(0, 3).map(text) as [string, string, string];
    for (const svg of [whole, diagram, slice]) {
      expect(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
      expect(svg).not.toContain("var(--");
      expect(svg).not.toMatch(/\sclass=/);
      expect(svg).not.toContain("aria-");
      expect(svg).not.toContain("tabindex");
      expect(svg).toContain("<!-- ThermoBRIDGE figure of");
      expect(svg).toContain("font-family:Lato, sans-serif");
      // No control: the cut's knob and the lever's.
      expect(svg).not.toContain('r="22"');
      const m = await measure(page, svg);
      expect(m.outside, "text outside the viewBox").toEqual([]);
      expect(m.title).not.toBeNull();
    }
    const [w, d, s] = [
      await measure(page, whole),
      await measure(page, diagram),
      await measure(page, slice),
    ];
    // The whole figure keeps the guide lines (the lever's among them); the single plots drop them.
    expect(w.guides).toBeGreaterThan(0);
    expect(d.guides).toBe(0);
    expect(s.guides).toBe(0);
    // The fields are paths, not an image.
    expect(w.images + d.images + s.images).toBe(0);
    // The diagram alone has its tick numbers; the slice panel's axis is under its band.
    expect(d.tickTop).not.toBeNull();
    expect(s.tickTop).toBeGreaterThan(s.bandBottom!);
    expect(w.height).toBeGreaterThan(d.height);
  }
});

test("the images follow the Labels button", async ({ page }) => {
  await open(page);
  const labels = page.locator(".labels-toggle");
  /** The texts of the elements matching `selector`, on the page or in an exported SVG. */
  const live = (selector: string) => page.locator(selector).allTextContents();
  const exported = async () => {
    const { entries } = await exportFigure(page, "SVG");
    return page.evaluate(
      (source) =>
        [...new DOMParser().parseFromString(source, "image/svg+xml").querySelectorAll("text")].map(
          (t) => t.textContent,
        ),
      text(entries[1]),
    );
  };
  // Field names and point names.
  await labels.click();
  await expect(labels).toHaveAttribute("aria-label", "Labels: field names and point names");
  const fields = await live(".phase-diagram .field-labels text");
  const points = await live(".phase-diagram .point-labels text");
  expect(fields.length).toBeGreaterThan(0);
  expect(points.length).toBeGreaterThan(0);
  const shown = await exported();
  for (const name of [...fields, ...points]) expect(shown).toContain(name);
  // None.
  await labels.click();
  await labels.click();
  await expect(labels).toHaveAttribute("aria-label", "Labels: none");
  const hidden = await exported();
  for (const name of [...fields, ...points]) expect(hidden).not.toContain(name);
});

test("Figure saves PNG images at the DPI chosen, 300 at first, recorded in pHYs", async ({
  page,
}) => {
  await open(page);
  const svg = await exportFigure(page, "SVG");
  for (const [dpi, choice] of [
    [300, undefined],
    [150, "150 DPI"],
    [600, "600 DPI"],
  ] as const) {
    // 600 DPI at the default 720 × 360 is too large; the smaller sizes fit at 600.
    const size = dpi === 600 ? "540 × 270" : undefined;
    const ref = size ? await exportFigure(page, "SVG", false, { size }) : svg;
    const png = await exportFigure(page, "PNG", false, { dpi: choice, size });
    expect(png.entries.map((e) => e.name)).toEqual([
      "Eutectic.png",
      "Eutectic-diagram.png",
      "Eutectic-slice.png",
      "Eutectic.json",
    ]);
    for (let k = 0; k < 3; k++) {
      const { width, height } = svgSize(text(ref.entries[k]));
      expect(pngSize(png.entries[k]!.data)).toEqual({
        width: Math.round((width * dpi) / 96),
        height: Math.round((height * dpi) / 96),
      });
      const ppm = Math.round(dpi / 0.0254);
      expect(pngPhys(png.entries[k]!.data)).toEqual([{ x: ppm, y: ppm, unit: 1 }]);
    }
    if (dpi === 300) expect(pngPhys(png.entries[0]!.data)[0]!.x).toBe(11811);
  }
  await expect(page.locator(".figure-note")).toBeEmpty();
});

test("a DPI too large for the figure is lowered for every image, and a note says so", async ({
  page,
}) => {
  await open(page);
  const svg = await exportFigure(page, "SVG", false, { size: "720 × 360" });
  const sizes = svg.entries.slice(0, 3).map((e) => svgSize(text(e)));
  const largest = sizes.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
  const pixels = (d: number) =>
    Math.round((largest.width * d) / 96) * Math.round((largest.height * d) / 96);
  // If 600 DPI fits at 720 × 360, this test needs a lower limit than the app's.
  expect(pixels(600)).toBeGreaterThan(16_777_216);
  let dpi = 600;
  while (pixels(dpi) > 16_777_216) dpi--;

  const png = await exportFigure(page, "PNG", false, { size: "720 × 360", dpi: "600 DPI" });
  for (let k = 0; k < 3; k++) {
    const { width, height } = sizes[k]!;
    expect(pngSize(png.entries[k]!.data)).toEqual({
      width: Math.round((width * dpi) / 96),
      height: Math.round((height * dpi) / 96),
    });
    const ppm = Math.round(dpi / 0.0254);
    expect(pngPhys(png.entries[k]!.data)).toEqual([{ x: ppm, y: ppm, unit: 1 }]);
  }
  const note = page.locator(".figure-note");
  await expect(note).toHaveAttribute("role", "status");
  await expect(note).toBeVisible();
  await expect(note).toHaveText(
    `Saved at ${dpi} DPI: 600 DPI is more than this browser can draw for a figure this size.`,
  );
  await expect(figureButton(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(note).toBeHidden();
  await expect(note).toBeEmpty();
});

test("the fields are vector paths in the diagram's images, with their patterns", async ({
  page,
}) => {
  for (const hash of ["", "#c6"]) {
    await open(page, hash);
    const { entries } = await exportFigure(page, "SVG");
    const [whole, diagram, slice] = entries.slice(0, 3).map(text) as [string, string, string];
    for (const svg of [whole, diagram, slice]) {
      expect(svg).not.toContain("<image");
      expect(svg).not.toContain("data:image");
      expect(svg).not.toContain("var(--");
      // Every pattern or clip a fill or clip-path names is in the file.
      for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g)) {
        expect(svg, `#${id}`).toContain(`id="${id}"`);
      }
    }
    expect(whole).toContain("url(#field-");
    expect(diagram).toContain("url(#field-");
    expect(slice).not.toContain("field-");
    // The fields are a few KB, where the raster was up to a few hundred.
    expect(whole.length, "the whole figure's size").toBeLessThan(BOUND);
  }
});

test("the images are light when the page is dark, and the page stays dark", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  const before = await page.locator(".phase-diagram svg").screenshot(STILL);
  const { entries } = await exportFigure(page, "SVG");
  const svg = text(entries[0]);
  // The light --fg and --bg, and none of the dark ones.
  expect(svg).toContain("rgb(0, 0, 0)");
  expect(svg).not.toContain("rgb(17, 17, 17)");
  expect(svg).not.toContain("rgb(242, 242, 242)");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.locator(".phase-diagram svg").screenshot(STILL)).toEqual(before);
});

test("in the α mode the export shows the system as the Δg^M mode would", async ({ page }) => {
  await open(page);
  await alphaRadio(page).check();
  // Move the knob off its start, so the Δg^M mode would take the system as a custom one.
  const knob = page.locator(".alpha-knob");
  await knob.focus();
  await knob.press("ArrowRight");
  await knob.press("ArrowUp");
  await expect(page.locator("#app")).toHaveAttribute("data-mode", "alpha");
  const caption = await page.locator(".alpha-summary").first().textContent();

  const tdb = await exportTdb(page);
  const figure = await exportFigure(page, "SVG");
  expect(figure.entries).toHaveLength(4);
  const whole = await measure(page, text(figure.entries[0]));
  expect(whole.guides).toBeGreaterThan(0);
  // The page is still in the α mode, its caption and pad unchanged.
  await expect(page.locator("#app")).toHaveAttribute("data-mode", "alpha");
  await expect(page.locator(".alpha-summary").first()).toHaveText(caption!);
  await expect(page.locator(".alpha-pad")).toBeVisible();
  await expect(page.locator(".slice-panel svg")).toBeHidden();

  // The same files as after leaving the α mode.
  await dgRadio(page).check();
  await expect(page.locator("#app")).toHaveAttribute("data-mode", "dg");
  const after = await exportTdb(page);
  expect(after.name).toBe(tdb.name);
  expect(after.entries.map(text)).toEqual(tdb.entries.map(text));
  expect(text(figure.entries.at(-1))).toBe(text(after.entries.at(-1)));
});

test("the Figure menu opens from the keyboard and closes on Escape; axe finds no violations", async ({
  page,
}) => {
  await open(page);
  await figureButton(page).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menu", { name: "Figure format" })).toBeVisible();
  await expect(figureButton(page)).toHaveAttribute("aria-expanded", "true");
  const all = page.getByRole("menuitemradio", { name: /^\d+ unique cuts?$/ });
  const current = page.getByRole("menuitemradio", { name: "Current cut" });
  await expect(all).toBeFocused();
  await expect(all).toHaveAttribute("aria-checked", "false");
  await expect(current).toHaveAttribute("aria-checked", "true");
  // Choosing all unique cuts leaves the menu open, and unchecks the current cut.
  await page.keyboard.press("Enter");
  await expect(all).toHaveAttribute("aria-checked", "true");
  await expect(current).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(current).toBeFocused();
  // Then the three plot sizes, the three DPIs, SVG and PNG.
  for (const name of ["360 × 180", "540 × 270", "720 × 360", "150 DPI", "300 DPI", "600 DPI"]) {
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitemradio", { name })).toBeFocused();
  }
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "SVG" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "PNG" })).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("menuitem", { name: "PNG" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(all).toBeFocused();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(figureButton(page)).toBeFocused();
  // A press elsewhere closes it too.
  await figureButton(page).click();
  await page.locator("footer").click({ position: { x: 1, y: 1 } });
  await expect(page.getByRole("menu")).toBeHidden();
});

test("the plot size and the DPI are each one choice, kept while the page is open", async ({
  page,
}) => {
  await open(page);
  await figureButton(page).click();
  const menu = page.getByRole("menu", { name: "Figure format" });
  const checked = (group: string) =>
    menu
      .getByRole("group", { name: group })
      .locator('[role="menuitemradio"][aria-checked="true"]')
      .allTextContents();
  expect(await checked("Plot size")).toEqual(["720 × 360"]);
  expect(await checked("PNG resolution")).toEqual(["300 DPI"]);
  await page.getByRole("menuitemradio", { name: "360 × 180" }).click();
  await page.getByRole("menuitemradio", { name: "600 DPI" }).click();
  await expect(menu).toBeVisible();
  expect(await checked("Plot size")).toEqual(["360 × 180"]);
  expect(await checked("PNG resolution")).toEqual(["600 DPI"]);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await figureButton(page).click();
  expect(await checked("Plot size")).toEqual(["360 × 180"]);
  expect(await checked("PNG resolution")).toEqual(["600 DPI"]);
  await expect(page.getByRole("menuitem", { name: "PNG" })).toHaveAttribute(
    "title",
    "Images at the size and resolution chosen above",
  );
});

test("each image's plot area is the size chosen, with its labels inside the viewBox", async ({
  page,
}) => {
  await open(page);
  for (const [size, width, height] of [
    ["360 × 180", 360, 180],
    ["540 × 270", 540, 270],
    ["720 × 360", 720, 360],
  ] as const) {
    const { entries } = await exportFigure(page, "SVG", false, { size });
    for (const entry of entries.slice(0, 3)) {
      const m = await measure(page, text(entry));
      expect(m.plot, entry.name).toEqual({ width, height });
      expect(m.outside, `${entry.name} at ${size}`).toEqual([]);
    }
  }
});

test("an export at another size leaves the page's plots as they were", async ({ page }) => {
  await open(page);
  await leverToggle(page).click();
  const sizes = () =>
    page.evaluate(() => {
      const attrs = (sel: string) => {
        const el = document.querySelector(sel)!;
        return [el.getAttribute("width"), el.getAttribute("height")];
      };
      const canvas = document.querySelector<HTMLCanvasElement>(".phase-diagram canvas")!;
      return {
        diagram: attrs(".phase-diagram svg"),
        slice: attrs(".slice-panel svg"),
        canvas: [canvas.width, canvas.height, canvas.style.width, canvas.style.height],
      };
    });
  const before = await sizes();
  const cut = await page.locator(".cut-handle").getAttribute("aria-valuenow");
  const knob = await page.locator(".lever-knob").boundingBox();
  const shot = await page.locator(".phase-diagram svg").screenshot(STILL);
  await exportFigure(page, "SVG", false, { size: "360 × 180" });
  expect(await sizes()).toEqual(before);
  await expect(page.locator(".cut-handle")).toHaveAttribute("aria-valuenow", cut!);
  expect(await page.locator(".lever-knob").boundingBox()).toEqual(knob);
  expect(await page.locator(".phase-diagram svg").screenshot(STILL)).toEqual(shot);
});

/** The SVG files of one export from a fresh page in a context with `options`. */
async function exportIn(
  browser: Browser,
  options: Parameters<Browser["newContext"]>[0],
  size: SizeText,
  date: number,
) {
  const context = await browser.newContext({ ...options, acceptDownloads: true });
  try {
    const page = await context.newPage();
    // One date in both contexts, for the comment.
    await page.clock.setFixedTime(date);
    await open(page, "#c1");
    const { entries } = await exportFigure(page, "SVG", false, { size });
    return entries.slice(0, 3).map(text);
  } finally {
    await context.close();
  }
}

test("an export is the same from a phone at 3× and a laptop at 1×", async ({ browser }) => {
  test.slow();
  const date = Date.now();
  for (const size of ["360 × 180", "540 × 270", "720 × 360"] as const) {
    const phone = await exportIn(
      browser,
      {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
      },
      size,
      date,
    );
    const laptop = await exportIn(
      browser,
      { viewport: { width: 1280, height: 960 }, deviceScaleFactor: 1 },
      size,
      date,
    );
    for (let k = 0; k < 3; k++) expect(phone[k], `image ${k} at ${size}`).toBe(laptop[k]);
  }
});

/**
 * The lightest pixel along the row at T, for X in [X0, X1], against the field just above and
 * below it, when `svg` (a diagram alone) is drawn at `scale`: how much lighter, in 0–255 grey.
 */
async function seam(
  page: Page,
  svg: string,
  window: { Tmin: number; Tmax: number },
  T: number,
  [X0, X1]: [number, number],
  scale: number,
) {
  return page.evaluate(
    async ({ svg, window, T, X0, X1, scale, margin, plot }) => {
      const [vx, vy, vw, vh] = /viewBox="([^"]+)"/.exec(svg)![1]!.split(" ").map(Number) as [
        number,
        number,
        number,
        number,
      ];
      const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(vw * scale);
      canvas.height = Math.round(vh * scale);
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const grey = (x: number, y: number) => {
        const k = 4 * (Math.round(y) * canvas.width + Math.round(x));
        return (data[k]! + data[k + 1]! + data[k + 2]!) / 3;
      };
      const px = (X: number) => (margin.left - vx + X * plot.width) * scale;
      const y =
        (margin.top - vy + ((window.Tmax - T) / (window.Tmax - window.Tmin)) * plot.height) * scale;
      let worst = -Infinity;
      for (let x = Math.ceil(px(X0)); x <= px(X1); x++) {
        // The field beside the row, away from any seam: the darker of the two sides (one side
        // may be a lighter checker cell).
        const beside = Math.min(grey(x, y - 4 * scale), grey(x, y + 4 * scale));
        for (let dy = -scale; dy <= scale; dy++) worst = Math.max(worst, grey(x, y + dy) - beside);
      }
      return worst;
    },
    {
      svg,
      window,
      T,
      X0,
      X1,
      scale,
      margin: { top: 12, left: 50 },
      plot: { width: 720, height: 360 },
    },
  );
}

test("two fields of one kind that meet show no seam, at 1× and 3×", async ({ page }) => {
  const labels = page.locator(".labels-toggle");
  const cases = [
    // The α field below and above (h)'s eutectic, left of its line.
    { id: "h", kind: "eutectic", X: [0.02, 0.07] },
    // The liquid below and above 1804 K, where k's liquid dome closes, beside the dome: its top
    // is flat, so its boundary runs within a few px of the row from about X = 0.35 to 0.65.
    { id: "k", kind: "critical", X: [0.05, 0.25] },
  ] as const;
  for (const { id, kind, X } of cases) {
    const { params, window } = preset(id);
    const T = scan(params, window)
      .events.filter((e) => e.kind === kind)
      .at(-1)!.T;
    await open(page, `#${id};T,1000`);
    while ((await labels.getAttribute("aria-label")) !== "Labels: none") await labels.click();
    const { entries } = await exportFigure(page, "SVG");
    for (const scale of [1, 3]) {
      const lighter = await seam(page, text(entries[1]), window, T, [...X], scale);
      expect(lighter, `${id} at ${scale}×`).toBeLessThanOrEqual(3);
    }
  }
});
