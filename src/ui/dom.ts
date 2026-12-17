// Small DOM helpers shared by the UI modules (plan §13.2 CR4).

let nextId = 0;

/**
 * A page-unique id or name, `<prefix>-<n>`, from one counter: the same on every load and device,
 * so that a figure export's SVG text is too (plan §9 phase 21, B15).
 */
export function uniqueId(prefix: string): string {
  return `${prefix}-${++nextId}`;
}

/**
 * Calls `listener` each time `devicePixelRatio` changes, as when the window moves to a screen of
 * another density (B25 e): a media query for the current ratio, armed again after each change.
 */
export function onResolutionChange(listener: () => void): void {
  if (typeof matchMedia === "undefined") return;
  const arm = () =>
    matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener(
      "change",
      () => {
        arm();
        listener();
      },
      { once: true },
    );
  arm();
}
