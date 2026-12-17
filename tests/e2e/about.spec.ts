// Adapted from pTerrain's tests/e2e/about.spec.ts.

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, leverToggle, setWidth, test } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.goto("./");
  await expect(page.locator(".phase-diagram svg")).toBeVisible();
});

const openButton = (page: Page) => page.getByRole("button", { name: "About", exact: true });
const dialog = (page: Page) => page.getByRole("dialog", { name: "About ThermoBRIDGE" });

test("the info button sits right of the logo, borderless and 44 px square", async ({ page }) => {
  const logo = (await page.locator(".logo").boundingBox())!;
  const info = (await openButton(page).boundingBox())!;
  expect(info.x).toBeGreaterThanOrEqual(logo.x + logo.width);
  expect(Math.abs(info.y + info.height / 2 - (logo.y + logo.height / 2))).toBeLessThan(3);
  expect(info.width).toBe(44);
  expect(info.height).toBe(44);
  await expect(openButton(page)).toHaveCSS("border-top-width", "0px");
  await expect(openButton(page)).toHaveAttribute("title", /what each of its buttons is for/);
});

test("it opens a modal overlay that summarizes the app and explains each control", async ({
  page,
}) => {
  await openButton(page).click();
  await expect(dialog(page)).toBeVisible();
  expect(await dialog(page).evaluate((el) => el.matches(":modal"))).toBe(true);
  await expect(dialog(page).locator(".dialog-body > p").first()).toContainText("phase diagram");
  // It spells out the name, with the capitals of "BRIDGE" in bold.
  await expect(dialog(page).locator(".dialog-body > p").first()).toContainText(
    "ThermoBRIDGE (Binary Regular-solution Interactive Diagram Generator for Education)",
  );
  expect(
    await dialog(page).locator(".dialog-body > p").first().locator("b").allTextContents(),
  ).toEqual(["B", "R", "I", "D", "G", "E"]);
  const names = await dialog(page).locator("dt .visually-hidden").allTextContents();
  expect(names).toEqual([
    "Logo",
    "Mode",
    "System menu",
    "Lever",
    "Metastable",
    "Labels",
    "Share",
    "Theme",
    "α pad",
    "Stay on the axes",
    "T_m,B slider",
    "Line Compound",
    "Compound sliders",
    "Pad or sliders",
    "X₀ slider",
    "Play",
    "Restart",
    "Export TDB and Export figure(s)",
    "Parameters",
    "Add compound",
    "Apply",
    "Import and Export",
    "Model Details",
  ]);
  // Every key holds a copy of its control, and every copy is described.
  for (const key of await dialog(page).locator(".about-key").all())
    expect(await key.evaluate((el) => el.childElementCount)).toBeGreaterThan(0);
  expect(await dialog(page).locator("dd").count()).toBe(names.length);
});

test("a control missing from the page leaves its key empty and the overlay opens", async ({
  page,
}) => {
  const warnings: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "warning") warnings.push(msg.text());
  });
  await page.locator(".model-details-button").evaluate((el) => el.remove());
  await openButton(page).click();
  await expect(dialog(page)).toBeVisible();
  expect(await dialog(page).evaluate((el) => (el as HTMLDialogElement).open)).toBe(true);
  // Its key is empty; the others hold their copies.
  const key = dialog(page).locator('.about-key[data-selector=".model-details-button"]');
  expect(await key.evaluate((el) => el.childElementCount)).toBe(0);
  await expect(dialog(page).locator(".about-key .lever-toggle")).toHaveCount(1);
  expect(warnings).toEqual(["ThermoBRIDGE: the About overlay found no .model-details-button"]);
});

test("the copies look like the controls, show their state and do nothing", async ({ page }) => {
  await leverToggle(page).click();
  await openButton(page).click();
  const copy = (sel: string) => dialog(page).locator(`.about-key ${sel}`);
  // Styled as on the page.
  for (const sel of [".lever-toggle", ".metastable-toggle", ".share"]) {
    const [real, copied] = await Promise.all(
      [page.locator(`header ${sel}`), copy(sel)].map((l) =>
        l.evaluate((el) => {
          const s = getComputedStyle(el);
          return [s.height, s.borderTopWidth, s.borderRadius, s.backgroundColor];
        }),
      ),
    );
    expect(copied, sel).toEqual(real);
  }
  // The theme key shows both symbols, moon / sun.
  await expect(dialog(page).locator(".about-key .theme-toggle")).toHaveCount(2);
  await expect(dialog(page).locator(".about-slash")).toHaveText("/");
  // In the page's current state.
  await expect(copy(".lever-toggle")).toHaveAttribute("aria-pressed", "true");
  // Inert: neither focusable nor clickable, and hidden from screen readers.
  await expect(dialog(page).getByRole("button", { name: "Lever rule" })).toHaveCount(0);
  await copy(".lever-toggle").click({ force: true });
  await page.keyboard.press("Escape");
  await expect(page.locator("header .lever-toggle")).toHaveAttribute("aria-pressed", "true");
});

test("the export row's copy fills its key, the two buttons side by side", async ({ page }) => {
  await openButton(page).click();
  const key = dialog(page).locator(".about-key:has(> .export-row)");
  const width = (await key.boundingBox())!.width;
  const buttons = key.locator(".btn");
  const tdb = (await buttons.nth(0).boundingBox())!;
  const figure = (await buttons.nth(1).boundingBox())!;
  expect(tdb.height).toBe(44);
  expect(figure.height).toBe(44);
  expect(figure.x).toBeGreaterThanOrEqual(tdb.x + tdb.width);
  expect(tdb.width + figure.width).toBeGreaterThan(width * 0.9);
});

test("the Play and Restart copies centre their icon on the label, as on the page", async ({
  page,
}) => {
  await openButton(page).click();
  for (const sel of [".cooling-play", ".cooling-restart"]) {
    const [icon, button] = await dialog(page)
      .locator(`.about-key ${sel}`)
      .evaluate((el) =>
        [el.querySelector(".icon")!, el].map((e) => {
          const r = e.getBoundingClientRect();
          return r.y + r.height / 2;
        }),
      );
    expect(Math.abs(icon! - button!), sel).toBeLessThan(1);
  }
});

test("only its body scrolls, not the dialog around it", async ({ page }) => {
  await setWidth(page, 1280, 600);
  await openButton(page).click();
  const about = page.locator(".about");
  expect(await about.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
  const body = about.locator(".dialog-body");
  expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
});

test("Esc closes it and returns focus to the info button", async ({ page }) => {
  await openButton(page).click();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(openButton(page)).toBeFocused();
});

test("on a phone it causes no sideways scroll", async ({ page }) => {
  await setWidth(page, 375, 800);
  await openButton(page).click();
  await expect(dialog(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(
    false,
  );
});

test("the α pad's copy is drawn before the α mode has ever opened, also on a phone", async ({
  page,
}) => {
  await setWidth(page, 375, 800);
  await openButton(page).click();
  const pad = dialog(page).locator(".about-key .alpha-pad svg");
  await expect(pad).toHaveAttribute("viewBox", /^0 0 [1-9]\d*(\.\d+)? [1-9]\d*(\.\d+)?$/);
  const knob = (await dialog(page).locator(".about-key .alpha-pad .alpha-knob").boundingBox())!;
  const box = (await pad.boundingBox())!;
  expect(knob.x).toBeGreaterThan(box.x);
  expect(knob.x + knob.width).toBeLessThan(box.x + box.width);
});

test("it shows copies of the mode toggle, the α pad, the lock, the sliders and Line Compound", async ({
  page,
}) => {
  await page.getByRole("radio", { name: "Alpha" }).check();
  await openButton(page).click();
  const copy = (sel: string) => dialog(page).locator(`.about-key ${sel}`);
  // The toggle's copy shows the α mode, and leaves the page's toggle as it was.
  await expect(copy(".mode-toggle input")).toHaveCount(3);
  expect(
    await copy(".mode-toggle input").evaluateAll((els) =>
      els.map((el) => (el as HTMLInputElement).checked),
    ),
  ).toEqual([false, true, false]);
  await expect(page.locator("header .mode-toggle input[value=alpha]")).toBeChecked();
  // The pad's copy is scaled to the key, with the knob and the seven grid presets.
  const pad = copy(".alpha-pad svg");
  const box = (await pad.boundingBox())!;
  expect(box.width).toBe(160);
  expect(box.height).toBe(160);
  await expect(pad).toHaveAttribute("viewBox", /^0 0 \d+(\.\d+)? \d+(\.\d+)?$/);
  await expect(copy(".alpha-pad .pad-preset")).toHaveCount(7);
  await expect(copy(".alpha-pad .alpha-knob")).toHaveCount(1);
  await expect(copy(".alpha-lock input")).not.toBeChecked();
  expect((await copy(".tmb-input input[type=range]").boundingBox())!.height).toBeGreaterThan(70);
  // Line Compound, and the compound's three sliders, shown though the box is unticked.
  await expect(copy(".alpha-add-compound input")).not.toBeChecked();
  await expect(copy(".alpha-compound input[type=range]")).toHaveCount(3);
  for (const range of await copy(".alpha-compound input[type=range]").all()) {
    expect((await range.boundingBox())!.height).toBeGreaterThan(70);
  }
  // They stay in the key's column, clear of the text beside it.
  const sliders = (await copy(".alpha-compound").boundingBox())!;
  const text = (await dialog(page)
    .locator("dd")
    .filter({ hasText: "eleven stops" })
    .boundingBox())!;
  expect(sliders.x + sliders.width).toBeLessThanOrEqual(text.x);
  // Inert: the knob's copy is no slider for screen readers.
  await expect(dialog(page).getByRole("slider")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator("header .mode-toggle input[value=alpha]")).toBeChecked();
});

test("axe finds no violations in the open About overlay", async ({ page }) => {
  await openButton(page).click();
  await expect(dialog(page)).toBeVisible();
  const results = await new AxeBuilder({ page }).include(".about").analyze();
  expect(results.violations).toEqual([]);
});
