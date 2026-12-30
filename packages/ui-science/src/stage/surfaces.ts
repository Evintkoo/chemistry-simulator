/** Which isosurfaces a field shows, and how they look. Values are electrons (or amplitude) per bohr^3. */
export type Level = { readonly iso: number; readonly negate: boolean; readonly color: string; readonly opacity: number; readonly label: string };

export function surfaceLevels(signed: boolean, iso: number | null): readonly Level[] {
  if (signed) {
    const at = iso ?? 0.05;
    return [
      { iso: at, negate: false, color: "#F59A4A", opacity: 0.3, label: `+${at} phase` },
      { iso: at, negate: true, color: "#4FA8F0", opacity: 0.3, label: `-${at} phase` },
    ];
  }
  if (iso !== null) return [{ iso, negate: false, color: "#5CC8F5", opacity: 0.24, label: `density ${iso}` }];
  // A faint outer cloud and a denser core.
  return [
    { iso: 0.02, negate: false, color: "#4C8FF0", opacity: 0.13, label: "density 0.02" },
    { iso: 0.15, negate: false, color: "#6FE3E0", opacity: 0.22, label: "density 0.15" },
  ];
}
