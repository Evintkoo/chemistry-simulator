/**
 * Props of the simulation stage (docs/specs/2026-12-30-live-simulation.md, L4).
 * A decoded live frame from web-client's `decodeLive` fits `StageFrame` as it is.
 */
import type { Atom } from "@bstudio/contracts";
import type { MutableRefObject, ReactNode } from "react";

export type Vec3 = readonly [number, number, number];
export type ColorBy = "species" | "speed" | "energy" | "force";
/** "ball" shows bonds between close atoms; "sphere" is atoms only. */
export type StageStyle = "sphere" | "ball";
export type Numbers = Float32Array | Float64Array;

/** An L2 frame: the header fields the stage reads, and the payload arrays by name. */
export type StageFrame = {
  readonly header: {
    readonly seq: number;
    readonly kind: "atoms" | "density";
    readonly step: number;
    readonly total: number | null;
    /** atoms */
    readonly cell?: Vec3;
    readonly scalar_name?: "speed" | "energy" | "force";
    /** density */
    readonly atoms?: readonly { readonly z: number; readonly xyz_bohr: Vec3 }[];
    readonly origin?: Vec3;
    readonly spacing?: number | Vec3;
    readonly arrays: readonly { readonly name: string; readonly shape: readonly number[] }[];
  };
  readonly arrays: Readonly<Record<string, Float32Array>>;
};

export type MoleculeAtom = { readonly z: number; readonly position: Vec3 };
export type DensityGrid = {
  readonly origin: Vec3;
  /** Step vectors in bohr; the field is indexed (i*ny+j)*nz+k. */
  readonly axes: readonly [Vec3, Vec3, Vec3];
  readonly shape: Vec3;
};

export type StageData =
  /** A live frame of either kind. */
  | { readonly kind: "frame"; readonly frame: StageFrame }
  /** One stored trajectory frame: `positions` is [N,3] flattened. Change `positions` to move on. */
  | {
      readonly kind: "trajectory";
      readonly positions: Numbers;
      readonly cell: Vec3 | null;
      readonly scalar?: Numbers;
      readonly scalarName?: "speed" | "energy" | "force";
      /** The values at the two ends of the color ramp, e.g. one range for a whole replay. Without it the range follows the state. */
      readonly scalarRange?: readonly [number, number];
      readonly species?: readonly string[];
    }
  /** A structure as edited or imported. */
  | {
      readonly kind: "structure";
      readonly atoms: readonly Atom[];
      readonly cell: readonly [Vec3, Vec3, Vec3] | null;
      readonly unit: string;
      /** False for unwrapped positions: they are drawn where they are, also outside the cell. Default true. */
      readonly wrapped?: boolean;
      /** False to measure straight between the positions, not to the nearest periodic image. Default true. */
      readonly minimumImage?: boolean;
    }
  /** Nuclei with bonds. */
  | { readonly kind: "molecule"; readonly atoms: readonly MoleculeAtom[]; readonly unit: "bohr" | "angstrom" }
  /** A stored field over a molecule: a density, or with `signed` an orbital's two phases. */
  | {
      readonly kind: "density";
      readonly atoms: readonly { readonly z: number; readonly xyz_bohr: Vec3 }[];
      readonly grid: DensityGrid;
      readonly field: Numbers;
      readonly signed?: boolean;
      readonly iso?: number;
    };

export type SimulationStageProps = {
  /** Names the view for screen readers, for example "Liquid argon, 256 atoms". */
  readonly label: string;
  /** Null while there is nothing to show yet; the stage then shows `empty`. */
  readonly data: StageData | null;
  /** Text shown while `data` is null. */
  readonly empty?: string;
  /** Default: the frame's scalar if it has one, else species. The stage offers the other choices itself. */
  readonly colorBy?: ColorBy;
  readonly style?: StageStyle;
  /** Drawn over the top of the stage, for readouts. Pointer events pass through except on its own controls. */
  readonly overlay?: ReactNode;
  readonly selectedIds?: readonly number[];
  readonly onSelect?: (ids: readonly number[]) => void;
  /** Set while there is a picture: resolves to a PNG of the current view. */
  readonly captureRef?: MutableRefObject<(() => Promise<Blob>) | null>;
  /** CSS height; the stage fills its parent's width. Default "100%" with a minimum of 320 px. */
  readonly height?: string | number;
};

/** A still picture for a card. Many previews share one renderer. */
export type StagePreviewProps = {
  readonly label: string;
  readonly data: StageData;
  readonly height?: string | number;
};
