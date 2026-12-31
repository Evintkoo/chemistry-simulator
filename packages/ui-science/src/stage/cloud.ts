/** Holds the field of the electron cloud as 3D textures, and turns one into the next. */
import { Data3DTexture, DataUtils, HalfFloatType, LinearFilter, Matrix4, RedFormat, Vector3, type IUniform } from "three";
import type { Grid } from "../fields/marchingTetrahedra.ts";

export type CloudField = { readonly grid: Grid; readonly values: ArrayLike<number>; readonly signed: boolean; readonly iso: number | null };

const MORPH_MS = 450;

/** Field index (i*ny+j)*nz+k: the texture is nz wide, ny high and nx deep. */
function texture(field: CloudField): Data3DTexture {
  const [nx, ny, nz] = field.grid.shape;
  const data = new Uint16Array(nx * ny * nz);
  for (let i = 0; i < data.length; i += 1) data[i] = DataUtils.toHalfFloat(Math.min(Math.max(field.values[i]!, -60000), 60000));
  const made = new Data3DTexture(data, nz, ny, nx);
  made.format = RedFormat;
  made.type = HalfFloatType;
  made.minFilter = LinearFilter;
  made.magFilter = LinearFilter;
  made.unpackAlignment = 1;
  made.needsUpdate = true;
  return made;
}

/** World to texture coordinates: the grid points sit at the middles of the texels. */
export function worldToField(grid: Grid): Matrix4 {
  const [a, b, c] = grid.axes;
  const [nx, ny, nz] = grid.shape;
  const toWorld = new Matrix4().set(
    a[0], b[0], c[0], grid.origin[0],
    a[1], b[1], c[1], grid.origin[1],
    a[2], b[2], c[2], grid.origin[2],
    0, 0, 0, 1,
  );
  // Grid indices (i, j, k) to texture coordinates (k, j, i).
  const toTexture = new Matrix4().set(
    0, 0, 1 / nz, 0.5 / nz,
    0, 1 / ny, 0, 0.5 / ny,
    1 / nx, 0, 0, 0.5 / nx,
    0, 0, 0, 1,
  );
  return toTexture.multiply(toWorld.invert());
}

const same = (a: CloudField, b: CloudField) => a.signed === b.signed && JSON.stringify(a.grid) === JSON.stringify(b.grid);

export class Cloud {
  private readonly uniforms: Record<string, IUniform>;
  private a: Data3DTexture | null = null;
  private b: Data3DTexture | null = null;
  private field: CloudField | null = null;
  private startedAt = 0;

  constructor(uniforms: Record<string, IUniform>) {
    this.uniforms = uniforms;
  }

  get shown(): boolean {
    return this.field !== null;
  }

  /** A new field on the same grid is faded into; anything else replaces what is there. */
  set(field: CloudField | null, now: number, calm: boolean): void {
    if (field !== null && this.field !== null && field.values === this.field.values && same(field, this.field)) return;
    const morph = !calm && field !== null && this.field !== null && same(field, this.field);
    const next = field === null ? null : texture(field);
    this.a?.dispose();
    if (morph) this.a = this.b;
    else {
      this.b?.dispose();
      this.a = next;
    }
    this.b = next;
    this.field = field;
    this.startedAt = morph ? now : -Infinity;
    if (field === null) return;
    const u = this.uniforms;
    u["uFieldA"]!.value = this.a;
    u["uFieldB"]!.value = this.b;
    u["uSigned"]!.value = field.signed;
    u["uLevel"]!.value = field.iso ?? 0.05;
    (u["uWorldToField"]!.value as Matrix4).copy(worldToField(field.grid));
    const [nx, ny, nz] = field.grid.shape;
    (u["uTexel"]!.value as Vector3).set(1 / nz, 1 / ny, 1 / nx);
    u["uCell"]!.value = Math.hypot(...field.grid.axes[0]);
    this.advance(now);
  }

  /** True while the change is still under way. */
  advance(now: number): boolean {
    const t = Math.min(Math.max((now - this.startedAt) / MORPH_MS, 0), 1);
    this.uniforms["uMix"]!.value = t;
    return t < 1;
  }

  dispose(): void {
    this.a?.dispose();
    if (this.b !== this.a) this.b?.dispose();
    this.a = this.b = this.field = null;
  }
}
