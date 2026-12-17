// Dragging a value on a plot (plan §4.2, §12 CR2, §13.2 CR5). `attachPointerDrag` holds what
// every drag shares: a primary-button press on a target starts it, pointer capture keeps it going
// off the target, the grab offset is kept in the value's own units, moves reach the store at most
// once per animation frame, the SVG carries a class for the `grabbing` cursor and the lifted look,
// the press focuses the control, and the release is applied at once. The α pad (alphaPad.ts)
// drags two values with it; `attachAxisDrag` is its one-axis case, for the cut and the cooling
// knob (T along y) and the lever knob and the X₀ triangle (X₀ along x, cutDrag.ts).

import { MARGIN } from "./geometry";
import { perFrame } from "./schedule";

export interface PointerDragOptions<V, G> {
  /** The SVG: it captures the pointer, and carries `draggingClass` during a drag. */
  svg: SVGSVGElement;
  /** The elements a pointer press starts a drag on. */
  targets: readonly SVGElement[];
  /** The element a press focuses. */
  focus: SVGElement;
  /**
   * The offset, in the value's units, that a press at (x, y) CSS px from the SVG's top left on
   * `target` keeps, or null to put the value under the pointer at once.
   */
  grab: (x: number, y: number, target: EventTarget | null) => G | null;
  /** The value under (x, y) with the grab's offset. */
  valueAt: (x: number, y: number, offset: G | null) => V;
  onChange: (value: V) => void;
  /** Applied to a dragged value, for a slight magnet; none by default. */
  snap?: (value: V) => V;
  /** The value after the key `event` on `focus`, or null for a key that does not move it. */
  keyStep?: (event: KeyboardEvent) => V | null;
  /** The class `svg` has during a drag. */
  draggingClass: string;
  /** Told when a pointer drag starts (true) and ends (false), after its last value. */
  onDrag?: (dragging: boolean) => void;
  /** Whether a press may start a drag now; always by default. */
  enabled?: () => boolean;
  /** Whether a press stops there, for a target that lies over another drag's (the lever's knob). */
  stopPropagation?: boolean;
}

/**
 * Lets a value be dragged, and stepped from the keyboard with `keyStep`. The offset keeps the
 * value from jumping to the pointer when it is grabbed off-centre, even if the plot resizes during
 * the drag. Pointer moves reach `onChange` at most once per animation frame, the latest one
 * winning, and the release is applied at once, so the final position is never dropped.
 */
export function attachPointerDrag<V, G>({
  svg,
  targets,
  focus,
  grab,
  valueAt,
  onChange,
  snap = (v) => v,
  keyStep,
  draggingClass,
  onDrag,
  enabled = () => true,
  stopPropagation = false,
}: PointerDragOptions<V, G>): void {
  /** The value under the pointer, with the offset and the magnet. */
  const pointerValue = (event: PointerEvent, offset: G | null) => {
    const box = svg.getBoundingClientRect();
    return snap(valueAt(event.clientX - box.left, event.clientY - box.top, offset));
  };
  const moves = perFrame(onChange);
  let drag: { pointerId: number; offset: G | null } | null = null;

  const onDown = (event: PointerEvent) => {
    // The primary button only (touch and pen report 0): a right-click opens the context menu
    // instead (B23).
    if (drag || event.button !== 0 || !enabled()) return;
    const box = svg.getBoundingClientRect();
    const offset = grab(event.clientX - box.left, event.clientY - box.top, event.target);
    drag = { pointerId: event.pointerId, offset };
    svg.setPointerCapture(event.pointerId);
    svg.classList.add(draggingClass);
    onDrag?.(true);
    event.preventDefault();
    if (stopPropagation) event.stopPropagation();
    focus.focus({ preventScroll: true });
    if (offset === null) moves.push(pointerValue(event, null));
  };
  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== drag?.pointerId) return;
    moves.push(pointerValue(event, drag.offset));
  };
  const onEnd = (event: PointerEvent) => {
    if (event.pointerId !== drag?.pointerId) return;
    // A release is where the pointer was let go; a cancel keeps the last move.
    if (event.type === "pointerup") moves.push(pointerValue(event, drag.offset));
    moves.flush();
    drag = null;
    svg.classList.remove(draggingClass);
    onDrag?.(false);
  };
  for (const target of targets) target.addEventListener("pointerdown", onDown);
  svg.addEventListener("pointermove", onMove);
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    svg.addEventListener(type, onEnd);
  }

  if (keyStep) {
    focus.addEventListener("keydown", (event) => {
      const next = keyStep(event);
      if (next === null) return;
      event.preventDefault();
      onChange(next);
    });
  }
}

export interface AxisDragOptions {
  /** The plot's SVG: it captures the pointer, and carries `draggingClass` during a drag. */
  svg: SVGSVGElement;
  /** The elements a pointer press starts a drag on. */
  targets: readonly SVGElement[];
  /** The element a press focuses, and whose key presses step the value. */
  focus: SVGElement;
  axis: "x" | "y";
  /** The value at a plot-area coordinate along `axis`, CSS px. */
  toValue: (px: number) => number;
  /** The value now. */
  value: () => number;
  /** The value after pressing `key`, or null for a key that does not move it. */
  keyStep: (key: string, value: number) => number | null;
  onChange: (value: number) => void;
  /** Applied to a dragged value (not a key's), for a slight magnet; none by default. */
  snap?: (value: number) => number;
  /** The class `svg` has during a drag, for the `grabbing` cursor and the lifted look. */
  draggingClass: string;
  /** Told when a pointer drag starts (true) and ends (false), after its last value. */
  onDrag?: (dragging: boolean) => void;
}

/**
 * Lets a value along one axis of a plot area be dragged (`attachPointerDrag`) and stepped. A
 * press never moves it: it keeps the offset from the pointer, so a press on the hit band beside
 * the line does not jump it there. A press stops at its target, since another drag's may lie
 * under it (the lever's knob is on the cut).
 */
export function attachAxisDrag({ axis, toValue, value, keyStep, ...rest }: AxisDragOptions): void {
  const along = (x: number, y: number) => toValue(axis === "x" ? x - MARGIN.left : y - MARGIN.top);
  attachPointerDrag<number, number>({
    ...rest,
    grab: (x, y) => value() - along(x, y),
    valueAt: (x, y, offset) => along(x, y) + (offset ?? 0),
    keyStep: (event) => keyStep(event.key, value()),
    stopPropagation: true,
  });
}
