// The export row above the Parameters panel (plan §9 phases 20–21): Export TDB saves the system
// as a CALPHAD database, Export figure(s) the plots as SVG or PNG images, each as one ZIP with the
// system's JSON file (figureExport.ts). Outside the panel's form, so both work with the panel
// closed and in the α and cooling modes. Figure's menu holds the cuts (the current cut, named by
// its T, or the N unique cuts: each cut of `seriesCuts`, from the top of the window down, or in
// the cooling mode `coolingCuts`, 1 K below each path event and at the bottom), the plot size and
// the PNG's DPI; a DPI too large for the figure is lowered, and a note under Figure says so.

import { labelledButton, report, setLabel } from "./buttons";
import { DEFAULT_PLOT_SIZE, PLOT_SIZES, type FigureFormat, type FigurePlots } from "./figure";
import { exportFigure, exportTdb, figureCuts } from "./figureExport";
import { formatInvariantT } from "./format";
import type { PlotSize } from "./geometry";
import { DATABASE, DOWNLOAD, PICTURE } from "./icons";
import { DEFAULT_DPI, DPIS } from "./png";
import type { Store } from "./state";

const FORMATS: readonly { format: FigureFormat; text: string; title: string }[] = [
  {
    format: "svg",
    text: "SVG",
    title: "Vector images at the size chosen above, with the text as text",
  },
  { format: "png", text: "PNG", title: "Images at the size and resolution chosen above" },
];

/** The unique cuts' tooltip in the Δg^M and α modes, and in the cooling mode. */
const UNIQUE_CUTS_TITLE =
  "Save the images at each distinct cut, from high to low T: one in each band of the same " +
  "phases, and one at each invariant and congruent point (not a pure component's melting point)";
const COOLING_CUTS_TITLE =
  "Save the images 1 K below each event on the cooling path, and at the bottom of the window";

/** What the note under Figure says when the DPI was lowered from `chosen` to `used`. */
export const loweredDpiText = (used: number, chosen: number) =>
  `Saved at ${used} DPI: ${chosen} DPI is more than this browser can draw for a figure this size.`;

/** A plot size as the menu writes it. */
const sizeText = ({ width, height }: PlotSize) => `${width} × ${height}`;

/**
 * Appends the row to `container`: TDB, and Figure with its menu: the cuts, the plot sizes, the
 * DPIs, then the formats, and the note under Figure. `plots` gives the plots once they are built,
 * after the row.
 */
export function createExportRow(
  container: HTMLElement,
  store: Store,
  plots: () => FigurePlots,
): void {
  const row = document.createElement("div");
  row.className = "export-row";
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "TDB and figure export");
  const tdb = labelledButton(
    "tdb",
    DATABASE,
    "Export TDB",
    "Export the applied system as a CALPHAD database, with its JSON file",
  );

  const box = document.createElement("div");
  box.className = "figure-box";
  const figure = labelledButton(
    "figure",
    PICTURE,
    "Export figure(s)…",
    "Choose the cuts, size and format, then export the plots as SVG or PNG images, with the " +
      "system's JSON file",
  );
  figure.setAttribute("aria-haspopup", "menu");
  figure.setAttribute("aria-expanded", "false");
  const menu = document.createElement("div");
  menu.className = "figure-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Figure format");
  menu.hidden = true;
  /**
   * A group of `menuitemradio`s named `label`, exactly one checked, `first` at first; choosing one
   * keeps the menu open. `chosen` gives the index of the checked one.
   */
  const radioGroup = (cls: string, label: string, texts: readonly string[], first: number) => {
    const group = document.createElement("div");
    group.className = `choice ${cls}`;
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", label);
    const radios = texts.map((text, k) => {
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", String(k === first));
      item.textContent = text;
      item.tabIndex = -1;
      item.addEventListener("click", () => {
        for (const r of radios) r.setAttribute("aria-checked", String(r === item));
      });
      group.append(item);
      return item;
    });
    menu.append(group);
    return {
      radios,
      chosen: () => radios.findIndex((r) => r.getAttribute("aria-checked") === "true"),
    };
  };
  // The unique cuts save a series (`seriesCuts`), counted on opening; the current cut, the
  // default, saves the one.
  const cuts = radioGroup("cuts", "Cuts", ["Unique cuts", "Current cut"], 1);
  const [uniqueCuts, currentCut] = cuts.radios;
  uniqueCuts!.title = UNIQUE_CUTS_TITLE;
  currentCut!.title = "Save the images at the current cut";
  const sizes = radioGroup(
    "plot-size",
    "Plot size",
    PLOT_SIZES.map(sizeText),
    PLOT_SIZES.indexOf(DEFAULT_PLOT_SIZE),
  );
  const dpis = radioGroup(
    "dpi",
    "PNG resolution",
    DPIS.map((d) => `${d} DPI`),
    DPIS.indexOf(DEFAULT_DPI as (typeof DPIS)[number]),
  );

  const formats = FORMATS.map(({ format, text, title }) => {
    const item = document.createElement("button");
    item.type = "button";
    item.setAttribute("role", "menuitem");
    item.dataset.format = format;
    setLabel(item, DOWNLOAD, text);
    item.title = title;
    item.tabIndex = -1;
    menu.append(item);
    return item;
  });
  const items = [...cuts.radios, ...sizes.radios, ...dpis.radios, ...formats];
  // Under Figure, after an export whose DPI was lowered: visible, and announced.
  const note = document.createElement("p");
  note.className = "figure-note";
  note.setAttribute("role", "status");
  box.append(figure, menu, note);
  row.append(tdb, box);
  container.append(row);

  const close = (refocus: boolean) => {
    if (menu.hidden) return;
    menu.hidden = true;
    figure.setAttribute("aria-expanded", "false");
    if (refocus) figure.focus();
  };
  const hideNote = () => {
    note.textContent = "";
  };
  const open = () => {
    hideNote();
    const cool = store.state.mode === "cool";
    const view = cool ? store.state : store.viewState("dg");
    const n = figureCuts(view).length;
    uniqueCuts!.textContent = `${n} unique ${n === 1 ? "cut" : "cuts"}`;
    uniqueCuts!.title = cool ? COOLING_CUTS_TITLE : UNIQUE_CUTS_TITLE;
    // Non-breaking spaces, so that a narrow menu wraps it as "Current cut" over "(1320 K)".
    const T = formatInvariantT(view.cut).replace(" ", "\u00a0");
    currentCut!.textContent = `Current\u00a0cut (${T})`;
    menu.hidden = false;
    figure.setAttribute("aria-expanded", "true");
    items[0]!.focus();
  };

  tdb.addEventListener("click", () => {
    try {
      exportTdb(store.viewState("dg"));
    } catch (err) {
      report(err);
    }
  });
  figure.addEventListener("click", () => (menu.hidden ? open() : close(false)));
  figure.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" && menu.hidden) {
      event.preventDefault();
      open();
    } else if (event.key === "Escape" && note.textContent) {
      event.preventDefault();
      hideNote();
    }
  });
  menu.addEventListener("keydown", (event) => {
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      items[(at + step + items.length) % items.length]!.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      items[event.key === "Home" ? 0 : items.length - 1]!.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "Tab") {
      close(false);
    }
  });
  for (const item of formats) {
    item.addEventListener("click", () => {
      close(true);
      hideNote();
      const options = {
        series: cuts.chosen() === 0,
        size: PLOT_SIZES[sizes.chosen()]!,
        dpi: DPIS[dpis.chosen()]!,
      };
      exportFigure(store, plots(), item.dataset.format as FigureFormat, options)
        .then(({ dpi }) => {
          // Not over the menu, should it have been opened again meanwhile.
          if (dpi !== options.dpi && menu.hidden) {
            note.textContent = loweredDpiText(dpi, options.dpi);
          }
        })
        .catch(report);
    });
  }
  // A press or focus outside the button and its menu closes it, and the note.
  const outside = (event: Event) => {
    if (box.contains(event.target as Node)) return;
    close(false);
    hideNote();
  };
  document.addEventListener("pointerdown", outside);
  document.addEventListener("focusin", outside);
}
