import { tdbButton, figureButton, text, entry, exportTdb, exportJson } from "./exportHelpers";
import { alphaRadio, expect, open, test } from "./fixtures";

// The export row (plan §9 phase 20): its place above the Parameters panel, Export TDB's ZIP and
// the JSON file in it, which Import opens again, both buttons in the α mode and on a phone.

test("the row sits above the Parameters panel and works with the panel closed", async ({
  page,
}) => {
  await open(page);
  const row = page.getByRole("group", { name: "TDB and figure export" });
  await expect(row).toBeVisible();
  const rowBox = (await row.boundingBox())!;
  const panelBox = (await page.locator(".parameters summary").boundingBox())!;
  expect(rowBox.y + rowBox.height).toBeLessThanOrEqual(panelBox.y);
  await expect(page.locator("details.parameters")).not.toHaveAttribute("open");
  // The two buttons share the row's width.
  const [a, b] = [
    (await tdbButton(page).boundingBox())!,
    (await figureButton(page).boundingBox())!,
  ];
  expect(Math.abs(a.width - b.width)).toBeLessThan(1);
  expect(a.height).toBeGreaterThanOrEqual(44);
  const { name } = await exportTdb(page);
  expect(name).toBe("Eutectic.zip");
});

test("TDB saves the database and the JSON file that Export writes, at (h) and c1", async ({
  page,
}) => {
  for (const [hash, base] of [
    ["", "Eutectic"],
    ["#c1", "Congruent_compound"],
  ] as const) {
    await open(page, hash);
    const { name, entries } = await exportTdb(page);
    expect(name).toBe(`${base}.zip`);
    expect(entries.map((e) => e.name)).toEqual([`${base}.tdb`, `${base}.json`]);
    expect(entries.every((e) => e.method === 0)).toBe(true);
    const tdb = text(entry(entries, `${base}.tdb`));
    expect(tdb).toContain("PARAMETER L(SOLID,A,B;0)");
    expect(tdb).toMatch(/^\$ Link: http:\/\/localhost:\d+\/#/m);
    if (hash === "#c1") expect(tdb).toContain("PHASE GAMMA % 2");
    expect(text(entry(entries, `${base}.json`))).toBe(await exportJson(page));
  }
});

test("the JSON file of an export opens again with Import", async ({ page }) => {
  await open(page, "#c1");
  const { entries } = await exportTdb(page);
  const json = entries.find((e) => e.name.endsWith(".json"))!;
  await open(page);
  await page.locator(".parameters summary").click();
  await page.locator('.parameters input[type="file"]').setInputFiles({
    name: json.name,
    mimeType: "application/json",
    buffer: Buffer.from(json.data),
  });
  await expect(page.locator(".system-label")).toHaveText("Congruent compound");
});

test("both buttons work in the α mode, outside the Parameters panel's lock", async ({ page }) => {
  await open(page);
  await alphaRadio(page).check();
  await expect(tdbButton(page)).toBeEnabled();
  await expect(figureButton(page)).toBeEnabled();
  await page.locator(".parameters summary").click();
  await expect(page.getByRole("button", { name: "Apply" })).toBeDisabled();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the row fits the width and its buttons are 44 px high", async ({ page }) => {
    await open(page);
    const row = page.getByRole("group", { name: "TDB and figure export" });
    await row.scrollIntoViewIfNeeded();
    const box = (await row.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    for (const b of [tdbButton(page), figureButton(page)]) {
      expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scroll).toBeLessThanOrEqual(390);
  });
});
