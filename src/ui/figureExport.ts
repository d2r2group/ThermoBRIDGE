// The TDB and figure exports (plan §9 phases 20–21, 24), each one ZIP with the system's JSON
// file; the menu that starts them is exportRow.ts. The α mode exports its system as the Δg^M mode
// would show it (`Store.viewState`); the cooling mode its own figure, the diagram, the cooling
// curve and the microstructure, and its system's TDB as the others do.

import { coolingCuts, seriesCuts, seriesName } from "./cutSeries";
import {
  addMetadata,
  buildCoolingFigures,
  buildFigures,
  DEFAULT_PLOT_SIZE,
  pngOf,
  svgText,
  type FigureFormat,
  type FigurePlots,
} from "./figure";
import type { PlotSize } from "./geometry";
import { shareUrl } from "./link";
import { DEFAULT_DPI, fittingDpi } from "./png";
import { stateAtCut, type State, type Store } from "./state";
import { appliedSystem, fileName, toSystemFile } from "./systemFile";
import { download } from "./systemIO";
import { toTdb } from "./tdb";
import { zip, type ZipEntry } from "./zip";

/** The cuts of a series for `state`: the cooling mode's (`coolingCuts`), else `seriesCuts`'. */
export function figureCuts(state: Readonly<State>): number[] {
  if (state.mode === "cool") {
    return state.cool.path
      ? coolingCuts(
          state.cool.path.path.events.map((e) => e.T),
          state.window,
        )
      : [];
  }
  return seriesCuts(state.diagram.scan.events, state.window).map(({ T }) => T);
}

/** What an export writes for `state`, the Δg^M mode's: its system, file base name and link. */
function exportOf(state: Readonly<State>) {
  const system = appliedSystem(state);
  const base = fileName(system.name).replace(/\.json$/, "");
  return { system, link: shareUrl(state), base, json: toSystemFile(system) };
}

/** Downloads `entries` as `<base>.zip`. */
function saveZip(base: string, entries: ZipEntry[]): void {
  const bytes = zip(entries);
  download(
    new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/zip" }),
    `${base}.zip`,
  );
}

/** The ZIP of the TDB export: `<base>.tdb` and `<base>.json`. */
export function exportTdb(state: Readonly<State>): void {
  const { system, link, base, json } = exportOf(state);
  saveZip(base, [
    { name: `${base}.tdb`, data: toTdb(system, link) },
    { name: `${base}.json`, data: json },
  ]);
}

/** What the Figure menu chose: a series or not, the plot size and the PNG's DPI. */
export interface FigureOptions {
  series?: boolean;
  size?: PlotSize;
  dpi?: number;
}

/**
 * The ZIP of the figure export: the three images in `format`, then `<base>.json`, at the plot size
 * `size`. With `series`, `<base>-series.zip` with the three images at each cut of `seriesCuts`,
 * named by their kind first and then the cut, `<base>-<both|diagram|slice>-<nn>-<T>K`, so that
 * they sort by kind and then by T, decreasing; each carries the link to its own cut. In the
 * cooling mode the four images of `buildCoolingFigures` (`<base>`, `-diagram`, `-curve` and
 * `-microstructure`; `-all` for the first in a series) at the cooling point, or at each cut of
 * `coolingCuts`, each carrying its cooling link. A PNG is
 * drawn at `dpi`, or, when the largest image would pass MAX_PNG_PIXELS at it, every image at the
 * largest DPI that fits (`fittingDpi`). Returns the DPI the PNGs were drawn at.
 */
export async function exportFigure(
  store: Store,
  plots: FigurePlots,
  format: FigureFormat,
  { series = false, size = DEFAULT_PLOT_SIZE, dpi = DEFAULT_DPI }: FigureOptions = {},
): Promise<{ dpi: number }> {
  // Text is measured in Lato, not a fallback font, so that the export is the same everywhere.
  await document.fonts?.ready;
  const cool = store.state.mode === "cool";
  const view = cool ? store.state : store.viewState("dg");
  const { system, base, json } = exportOf(view);
  const views = series
    ? figureCuts(view).map((T) => {
        const at = stateAtCut(view, T);
        return { ...at, cool: { ...at.cool, time: null } };
      })
    : [view];
  const figures = (cool ? buildCoolingFigures : buildFigures)(plots, views, store.state, size);
  const used =
    format === "png"
      ? fittingDpi(
          figures.flat().map(({ svg }) => ({
            width: Number(svg.getAttribute("width")),
            height: Number(svg.getAttribute("height")),
          })),
          dpi,
        )
      : dpi;
  const entries: ZipEntry[] = [];
  // By kind, then by cut.
  for (const kind of figures[0]?.keys() ?? []) {
    for (const [k, images] of figures.entries()) {
      const at = views[k]!;
      const { suffix, svg } = images[kind]!;
      addMetadata(svg, system.name, system.params, shareUrl(at));
      // The whole figure, which has no suffix of its own, is "both" in a series, "all" for the
      // cooling mode's three panels.
      const stem = series
        ? `${base}${suffix || (cool ? "-all" : "-both")}-${seriesName(k, at.cut)}`
        : base + suffix;
      entries.push({
        name: `${stem}.${format}`,
        data: format === "svg" ? svgText(svg) : await pngOf(svg, used),
      });
    }
  }
  entries.push({ name: `${base}.json`, data: json });
  saveZip(series ? `${base}-series` : base, entries);
  return { dpi: used };
}
