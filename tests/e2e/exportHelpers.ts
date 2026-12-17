// What the export specs share (export-tdb, export-figure and export-series.spec.ts): the row's
// buttons, the downloads and ZIPs they give, and facts about the images in them.

import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { unzip, type ZipRead } from "../zipReader";
import { expect } from "./fixtures";

export const tdbButton = (page: Page) => page.getByRole("button", { name: "TDB" });
export const figureButton = (page: Page) => page.getByRole("button", { name: "Figure" });

/** The download that `act` starts: its name and bytes. */
export async function downloaded(page: Page, act: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), act()]);
  return {
    name: download.suggestedFilename(),
    bytes: new Uint8Array(await readFile((await download.path())!)),
  };
}

/**
 * Screenshots taken with animations held at their start: the cut handle's hint ring pulses for
 * ever, so two screenshots of an unchanged page differ unless both catch it at the same moment.
 */
export const STILL = { animations: "disabled" } as const;

/**
 * The most the whole figure's SVG may hold at (h) and c6 at 720 × 360, characters: the first run
 * (November 2026) gave 115 K and 221 K, the field paths about 3 K of each.
 */
export const BOUND = 300_000;

export const text = (entry: ZipRead | undefined) => new TextDecoder().decode(entry!.data);
export const entry = (entries: ZipRead[], name: string) => entries.find((e) => e.name === name);

export async function exportTdb(page: Page) {
  const { name, bytes } = await downloaded(page, () => tdbButton(page).click());
  return { name, entries: unzip(bytes) };
}

/** What the Figure menu offers for the plot size and the DPI, as its items read. */
export type SizeText = "360 × 180" | "540 × 270" | "720 × 360";
export type DpiText = "150 DPI" | "300 DPI" | "600 DPI";

/** Exports the figure at all unique cuts for `series`, else the current cut, and at `size` and `dpi` when given. */
export async function exportFigure(
  page: Page,
  format: "SVG" | "PNG",
  series = false,
  { size, dpi }: { size?: SizeText; dpi?: DpiText } = {},
) {
  await figureButton(page).click();
  await page
    .getByRole("menuitemradio", { name: series ? / unique cuts?$/ : "Current cut" })
    .click();
  if (size) await page.getByRole("menuitemradio", { name: size }).click();
  if (dpi) await page.getByRole("menuitemradio", { name: dpi }).click();
  const { name, bytes } = await downloaded(page, () =>
    page.getByRole("menuitem", { name: format }).click(),
  );
  return { name, entries: unzip(bytes) };
}

/** What Export in the Parameters panel writes. */
export async function exportJson(page: Page) {
  await page.locator(".parameters summary").click();
  const { bytes } = await downloaded(page, () =>
    page.getByRole("button", { name: "Export", exact: true }).click(),
  );
  await page.locator(".parameters summary").click();
  return new TextDecoder().decode(bytes);
}

/**
 * Facts about an SVG file, measured in the page: each text's box inside the SVG's, the tick
 * numbers' and the band's places, and the count of dotted guide lines.
 */
export async function measure(page: Page, svgText: string) {
  return page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, "image/svg+xml");
    const svg = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
    const host = document.createElement("div");
    host.style.cssText = "position:absolute;left:0;top:0";
    host.append(svg);
    document.body.append(host);
    const box = svg.getBoundingClientRect();
    const texts = [...svg.querySelectorAll("text")].filter((t) => t.textContent);
    const outside = texts
      .filter((t) => {
        const r = t.getBoundingClientRect();
        return (
          r.left < box.left - 0.5 ||
          r.right > box.right + 0.5 ||
          r.top < box.top - 0.5 ||
          r.bottom > box.bottom + 0.5
        );
      })
      .map((t) => t.textContent);
    const tick = texts.find((t) => t.textContent === "0.5");
    const band = [...svg.querySelectorAll("rect")].find((r) => r.getAttribute("height") === "4");
    const guides = [...svg.querySelectorAll("line")].filter((l) =>
      /stroke-dasharray:\s*0(px)?,?\s+4(px)?/.test(l.getAttribute("style") ?? ""),
    ).length;
    // The plot area: the diagram's frame (top and right edges) or the slice panel's (bottom and
    // right).
    const frame = [...svg.querySelectorAll("path")]
      .map((p) =>
        /^M0,(?:0H([\d.]+)V([\d.]+)|([\d.]+)H([\d.]+)V0)$/.exec(p.getAttribute("d") ?? ""),
      )
      .find((m) => m);
    const result = {
      plot: frame
        ? frame[1]
          ? { width: Number(frame[1]), height: Number(frame[2]) }
          : { width: Number(frame[4]), height: Number(frame[3]) }
        : null,
      width: box.width,
      height: box.height,
      outside,
      tickTop: tick ? tick.getBoundingClientRect().top : null,
      bandBottom: band ? band.getBoundingClientRect().bottom : null,
      guides,
      images: svg.querySelectorAll("image").length,
      title: svg.querySelector(":scope > title")?.textContent ?? null,
    };
    host.remove();
    return result;
  }, svgText);
}

/** A PNG's width and height, from its IHDR chunk. */
export function pngSize(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  expect([...bytes.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** A PNG's pHYs chunks, each as its pixels per unit across and down and its unit. */
export function pngPhys(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const out: { x: number; y: number; unit: number }[] = [];
  for (let at = 8; at < bytes.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (type === "pHYs") {
      out.push({ x: view.getUint32(at + 8), y: view.getUint32(at + 12), unit: bytes[at + 16]! });
    }
    at += 12 + length;
  }
  return out;
}

/** An SVG file's width and height attributes. */
export function svgSize(source: string) {
  return {
    width: Number(/<svg[^>]* width="(\d+)"/.exec(source)![1]),
    height: Number(/<svg[^>]* height="(\d+)"/.exec(source)![1]),
  };
}
