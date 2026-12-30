/** Display data per element. Colors are CPK, brightened for a dark stage; radii are covalent, in angstrom. */
export type Element = { readonly symbol: string; readonly color: string; readonly radius: number };

const TABLE: readonly [string, string, number][] = [
  ["H", "#E8ECF4", 0.31], ["He", "#B8F2FF", 0.28], ["Li", "#C58CFF", 1.28], ["Be", "#C8F56B", 0.96], ["B", "#FFB5A0", 0.84],
  ["C", "#8D96A8", 0.76], ["N", "#5B7CFF", 0.71], ["O", "#FF4D55", 0.66], ["F", "#8CF07A", 0.57], ["Ne", "#A8E6F5", 0.58],
  ["Na", "#B57CF0", 1.66], ["Mg", "#9CE84A", 1.41], ["Al", "#D0AFB4", 1.21], ["Si", "#F0C79A", 1.11], ["P", "#FF9A3D", 1.07],
  ["S", "#FFE14D", 1.05], ["Cl", "#4DE05A", 1.02], ["Ar", "#86D9EC", 1.06],
];
const UNKNOWN: Element = { symbol: "?", color: "#9AA4BC", radius: 1 };
export const BOHR_PER_ANGSTROM = 1.8897261246;

export function element(z: number): Element {
  const row = TABLE[z - 1];
  return row === undefined ? UNKNOWN : { symbol: row[0], color: row[1], radius: row[2] };
}

export function elementBySymbol(symbol: string): Element | null {
  const z = TABLE.findIndex(([s]) => s === symbol) + 1;
  return z === 0 ? null : element(z);
}
