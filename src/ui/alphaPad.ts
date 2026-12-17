// The α mode's controls (plan §9 phases 17 and 19), in the slice panel's place or right of the
// diagram where the row holds both (alphaLayout.ts): the α pad (alphaPadSvg.ts) with the *Stay on
// the axes* box above it, the T_m,B slider right of it, *Line Compound* level with the lock and,
// while it is ticked, the compound's three sliders (alphaSliders.ts); in the side column, the
// values as number fields (alphaFields.ts). While the knob or a slider is held, the plots carry
// `alpha-holding`, which hides the diagram's caption (diagram/alphaCaption.ts). Every move goes
// through the drag's path (alphaDrag.ts): a preview at once, the full diagram once the knob rests
// or is let go. A position that cannot be computed keeps the last diagram, outlines the knob in
// --warning and says so under the pad. Where the knob goes is in alphaKnob.ts.

import { createAlphaDrag, type AlphaDrag } from "./alphaDrag";
import type { AlphaCache } from "./alphaCache";
import { createAlphaFields } from "./alphaFields";
import { alphaBoxGeometry, alphaSizes } from "./alphaLayout";
import {
  alphasAfterKey,
  alphasAt,
  grabOffset,
  onAxes,
  snapAlphas,
  toAxes,
  type Alphas,
} from "./alphaKnob";
import { createPadSvg, GRID_PRESETS } from "./alphaPadSvg";
import {
  ALPHA_COMPOUND,
  alphaPointOf,
  quantise,
  samePoint,
  type AlphaCompound,
  type AlphaPoint,
} from "./alphaPoint";
import {
  createCompoundSliders,
  createTmbSlider,
  createViewSwitch,
  type PadView,
} from "./alphaSliders";
import { attachPointerDrag } from "./axisDrag";
import { MARGIN, plotHeight, plotWidth, PRESET_MAGNET_PX, type PlotSize } from "./geometry";
import { attachModeLayout } from "./modeLayout";
import type { Params } from "../physics/gibbs";
import type { Store } from "./state";

/** What the warning under the pad says. */
export const CANNOT_COMPUTE = "This system could not be computed";

/** What *Line Compound* says on hover, and after entering at a compound with a range. */
export const COMPOUND_TITLE = "Add a line compound, with sliders for its X_c, Δh_f and Δs_f";
export const RANGE_DROPPED = "A compound with a range is not used in the α mode";

/**
 * The pad's side, CSS px, before the α mode first sizes it: drawn, so that the About overlay's copy
 * shows a pad, while `side` stays 0 and keeps it from taking drags.
 */
const UNSIZED_SIDE = 160;

export interface AlphaPadOptions {
  /** The drag's cache of diagrams; the `?timing` hook passes its own, which a test can stub. */
  cache?: AlphaCache;
}

/**
 * Builds the pad, the sliders and the switch over the lower plot of `plots` (whose last child is
 * the slice panel) and the value fields in `column` (the α and T_m,B ones in the box, while there
 * is no compound and they fit), and keeps them in sync with `store`.
 */
export function createAlphaPad(
  plots: HTMLElement,
  column: HTMLElement,
  store: Store,
  { cache }: AlphaPadOptions = {},
): void {
  const box = document.createElement("div");
  box.className = "alpha-box";
  const padCell = document.createElement("div");
  padCell.className = "alpha-pad";
  const lockRow = document.createElement("div");
  lockRow.className = "alpha-lock-row";
  box.append(padCell);
  plots.append(box);
  /** Marks the plots while the knob or a slider is held, which hides the diagram's caption. */
  const hold = (on: boolean) => plots.classList.toggle("alpha-holding", on);

  /** The knob's and the slider's position, which is the store's unless it cannot be computed. */
  let point: AlphaPoint = alphaPointOf(store.state.params);
  const locked = () => store.state.alpha.lock;
  /** The compound that *Line Compound* brings back, the last one of this visit to the α mode. */
  let shelved: AlphaCompound = point.compound ?? ALPHA_COMPOUND;
  let failed = false;
  let side = 0;
  /** Whether the box's empty column holds the α and T_m,B fields, while there is no compound. */
  let fieldsFit = false;
  /** What a narrow box (`compound-swap`) shows in the pad's place while there is a compound. */
  let view: PadView = "pad";

  // Made at the first move, so that the Δg^M mode starts no worker.
  let drag: AlphaDrag | null = null;
  const getDrag = () =>
    (drag ??= createAlphaDrag(store, {
      cache,
      active: () => store.state.mode === "alpha",
      onComputed: (ok, p) => {
        if (!samePoint(p, point)) return;
        failed = !ok;
        drawWarning();
      },
    }));

  /** Moves to `next`, and with `settle` shows its full diagram without waiting for a rest. */
  const go = (next: AlphaPoint, settle: boolean) => {
    point = quantise(next);
    draw();
    getDrag().move(point);
    if (settle) getDrag().release();
  };
  const goAlphas = (alphas: Alphas, settle: boolean) =>
    go({ ...point, ...(locked() ? toAxes(alphas) : alphas) }, settle);

  const pad = createPadSvg(padCell);

  // ---- The sliders and, on a narrow box, the switch between the pad and the compound's.
  const calls = { release: () => getDrag().release(), hold };
  const tmb = createTmbSlider((TmB) => go({ ...point, TmB }, false), calls);
  const compoundSliders = createCompoundSliders((patch) => {
    if (point.compound) go({ ...point, compound: { ...point.compound, ...patch } }, false);
  }, calls);
  const viewSwitch = createViewSwitch((v) => {
    view = v;
    draw();
  });
  box.append(lockRow, tmb.cell, compoundSliders.cell, viewSwitch.element);

  // ---- The lock and the warning.
  const lockLabel = document.createElement("label");
  lockLabel.className = "alpha-lock";
  const lockBox = document.createElement("input");
  lockBox.type = "checkbox";
  lockLabel.append(lockBox, "Stay on the axes");
  lockLabel.title = "Keep the knob on the α_s and α_l axes, so that one α changes at a time";
  const compoundLabel = document.createElement("label");
  compoundLabel.className = "alpha-add-compound";
  const compoundBox = document.createElement("input");
  compoundBox.type = "checkbox";
  compoundLabel.append(compoundBox, "Line Compound");
  compoundLabel.title = COMPOUND_TITLE;
  const warning = document.createElement("p");
  warning.className = "alpha-warning";
  warning.setAttribute("aria-live", "polite");
  const rowRight = document.createElement("div");
  rowRight.className = "alpha-row-right";
  rowRight.append(compoundLabel, warning);
  lockRow.append(lockLabel, rowRight);
  // Unticking keeps the compound, which ticking again within this visit brings back. On a narrow
  // box, ticking shows its sliders in the pad's place.
  compoundBox.addEventListener("change", () => {
    if (point.compound) shelved = point.compound;
    view = compoundBox.checked ? "compound" : "pad";
    go({ ...point, compound: compoundBox.checked ? shelved : null }, true);
  });
  // Ticking it again moves the knob to the nearest axis.
  lockBox.addEventListener("change", () => {
    store.setAlphaLock(lockBox.checked);
    if (locked() && !onAxes(point)) goAlphas(point, true);
  });

  // ---- The value fields in the side column, or in the box.
  const fields = createAlphaFields(column, box, {
    point: () => point,
    locked,
    go: (next) => go(next, true),
  });

  // ---- Pointer and keyboard on the pad.
  // A drag (not the keys, which would stick) is pulled slightly onto a grid preset's dot; under
  // the lock, only onto one on the axes. With a compound the dots are hidden, and pull nothing.
  const dragged = (alphas: Alphas) => {
    const p = locked() ? toAxes(alphas) : alphas;
    if (point.compound) return p;
    const targets = GRID_PRESETS.map((q) => q.params).filter((q) => !locked() || onAxes(q));
    return snapAlphas(p, targets, side, PRESET_MAGNET_PX);
  };
  const knob = pad.knob;
  attachPointerDrag<Alphas, Alphas>({
    svg: pad.svg,
    targets: [pad.svg],
    focus: knob,
    // Grabbed off-centre, the knob keeps its offset; pressed elsewhere, it jumps to the pointer.
    grab: (x, y, target) => (knob.contains(target as Node) ? grabOffset(point, x, y, side) : null),
    valueAt: (x, y, offset) => alphasAt(x, y, side, offset ?? undefined),
    snap: dragged,
    onChange: (alphas) => goAlphas(alphas, false),
    draggingClass: "alpha-dragging",
    onDrag: (dragging) => {
      hold(dragging);
      if (!dragging) getDrag().release();
    },
    enabled: () => side !== 0,
  });
  knob.addEventListener("keydown", (event) => {
    const next = alphasAfterKey(event.key, event.shiftKey, point, locked());
    if (!next) return;
    event.preventDefault();
    go({ ...point, ...next }, true);
  });

  // ---- Drawing.
  const drawWarning = () => {
    pad.setFailed(failed);
    warning.textContent = failed ? CANNOT_COMPUTE : "";
  };

  function draw() {
    pad.draw(point, side || UNSIZED_SIDE);
    tmb.show(point.TmB);
    const c = point.compound;
    compoundBox.checked = c !== null;
    compoundSliders.cell.hidden = c === null;
    viewSwitch.element.hidden = c === null;
    box.classList.toggle("show-compound", c !== null && view === "compound");
    viewSwitch.show(view, c);
    if (c) compoundSliders.show(c);
    fields.sync(fieldsFit);
  }

  /**
   * Each time the mode opens, from the Δg^M mode's parameters `from`: the store's position, the
   * lock as the store has it (unticked, unless a link ticks it), the pad (on a narrow box), no
   * warning, and *Line Compound* ticked for a line compound; for a compound with a range, which
   * the store dropped, its tooltip says why. A knob off the axes stays there until it is moved.
   */
  const open = (from?: Params) => {
    drag?.reset();
    point = alphaPointOf(store.state.params);
    shelved = point.compound ?? ALPHA_COMPOUND;
    compoundLabel.title = from?.compound?.width === "range" ? RANGE_DROPPED : COMPOUND_TITLE;
    lockBox.checked = locked();
    view = "pad";
    failed = false;
    drawWarning();
    draw();
  };
  pad.layout(UNSIZED_SIDE);
  open();
  store.watch(["mode", "alpha.lock"], (state, prev) => {
    if (state.mode === "alpha" && prev.mode !== "alpha") open(prev.params);
    else if (prev.mode === "alpha" && state.mode !== "alpha") drag?.reset();
    else if (state.alpha.lock !== prev.alpha.lock) lockBox.checked = state.alpha.lock;
  });

  // Under the diagram or beside it (`alphaBoxGeometry`), with an empty column `wideFree` px wide
  // beside it (null under it).
  const resize = (size: PlotSize, wideFree: number | null) => {
    const g = alphaBoxGeometry(size, wideFree);
    side = g.side;
    box.style.height = `${g.height}px`;
    box.classList.toggle("compound-tight", g.tight);
    box.style.setProperty("--pad", `${side}px`);
    box.style.left = wideFree !== null ? "" : `${MARGIN.left - g.reach}px`;
    box.style.width = `${g.width}px`;
    box.classList.toggle("compound-flat", g.sliders === "flat");
    box.classList.toggle("compound-swap", g.sliders === "swap");
    box.classList.toggle("row-from-tmb", g.rowFromTmb);
    box.classList.toggle("narrow-row", g.narrowRow);
    fieldsFit = g.fieldsFit;
    box.classList.toggle("fields-units", g.fieldsUnits);
    box.classList.toggle("fields-stacked", g.fieldsStacked);
    pad.layout(side);
    draw();
  };

  // The row of the plots and the side column gets `data-alpha="wide"` while the box sits beside
  // the diagram, which styles/layout.css lays out by, and the diagram's width as
  // `--alpha-plots-width`.
  const row = plots.parentElement ?? plots;
  attachModeLayout(row, store, "alpha", {
    sizes: (room) => alphaSizes(room.row, room.plots, room.height, room.max),
    apply: (sizes) => {
      if (sizes.wide) {
        row.dataset.alpha = "wide";
        row.style.setProperty("--alpha-plots-width", `${sizes.box}px`);
      } else {
        delete row.dataset.alpha;
        row.style.removeProperty("--alpha-plots-width");
      }
      if (plots.clientWidth === 0) return null;
      const width = plotWidth(sizes.wide ? sizes.box : plots.clientWidth);
      return {
        size: { width, height: plotHeight(width) },
        wideFree: sizes.wide ? sizes.free : null,
      };
    },
    resize: ({ size, wideFree }) => resize(size, wideFree),
    clear: () => {
      delete row.dataset.alpha;
      row.style.removeProperty("--alpha-plots-width");
    },
    // Under the diagram the pad follows the plots' width.
    observe: [plots],
  });
}
