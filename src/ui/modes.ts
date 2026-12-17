// What each of the three modes (plan §9 phases 16 and 23) shows and says, in one table: the mode
// toggle's segments, the diagram's accessible name, which shared parts a mode uses, and the
// tooltips of the controls it greys out. The parts a mode hides are hidden in one place each:
// most by the styles on `#app[data-mode]` (styles/layout.css), the rest by the code that reads
// this table.

/** The modes, in the toggle's order. */
export const MODE_IDS = ["dg", "alpha", "cool"] as const;
export type Mode = (typeof MODE_IDS)[number];

/** The tooltip of a control that the α mode greys out, on an element around it. */
export const NOT_IN_ALPHA = "Not used in the α mode";
/** What the Lever toggle's box says in the cooling mode, which greys it out. */
export const TIE_ALWAYS_SHOWN = "The tie line is always shown here";

export interface ModeInfo {
  /** The toggle's visible label (HTML), spoken name and tooltip. */
  html: string;
  name: string;
  title: string;
  /** The diagram's accessible name. */
  diagramLabel: string;
  /** Whether the slice panel is drawn; without it the diagram's X axis numbers its ticks. */
  hasSlice: boolean;
  /** Whether the lever rule is drawn: with the Lever toggle, always, or never. */
  lever: "toggle" | "always" | "never";
  /** What the screen-reader readout lists: the fields along the cut, the invariants, or both. */
  readout: { fields: boolean; invariants: boolean };
  /** Whether the system is set by the mode's own controls, which locks the Parameters form. */
  ownSystem: boolean;
  /** Why the mode greys out the Lever toggle and the System menu, if it does. */
  greyed: { lever?: string; system?: string };
}

export const MODE_INFO: Readonly<Record<Mode, ModeInfo>> = {
  dg: {
    html: "Δ<i>g</i><sup><i>M</i></sup>",
    name: "Delta g M",
    title: "Move a cut through one system, with its Gibbs energy curves below",
    diagramLabel: "T-X phase diagram with a horizontal cut",
    hasSlice: true,
    lever: "toggle",
    readout: { fields: true, invariants: false },
    ownSystem: false,
    greyed: {},
  },
  alpha: {
    html: "<i>α</i>",
    name: "Alpha",
    title: "Move through the systems by their interaction parameters α",
    diagramLabel: "T-X phase diagram",
    hasSlice: false,
    lever: "never",
    readout: { fields: false, invariants: true },
    ownSystem: true,
    greyed: { lever: NOT_IN_ALPHA, system: NOT_IN_ALPHA },
  },
  cool: {
    html: "<i>T</i>(<i>t</i>)",
    name: "Cooling",
    title: "Follow one composition as it cools, with its cooling curve and microstructure",
    diagramLabel: "T-X phase diagram with a cooling path",
    hasSlice: false,
    lever: "always",
    readout: { fields: true, invariants: true },
    ownSystem: false,
    greyed: { lever: TIE_ALWAYS_SHOWN },
  },
};

/** The toggle's segments, in order. */
export const MODES: readonly ({ mode: Mode } & ModeInfo)[] = MODE_IDS.map((mode) => ({
  mode,
  ...MODE_INFO[mode],
}));
