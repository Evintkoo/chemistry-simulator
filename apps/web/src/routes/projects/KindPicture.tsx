import type { Edition } from "@bstudio/contracts";

const BOX = [14, 26, 38, 50, 62].flatMap((x) => [12, 24, 36].map((y) => [x + (y === 24 ? 5 : 0), y] as const));

/** A small picture that tells atoms in a box from a molecule, without a drawing context per row. */
export function KindPicture({ edition }: { readonly edition: Edition }) {
  return (
    <svg viewBox="0 0 72 48" role="img" aria-label={edition === "materials" ? "Atoms in a box" : "Molecule"}>
      {edition === "materials" ? (
        <g fill="#c9d3e6">
          <rect x="6" y="4" width="66" height="40" fill="none" stroke="#6c7b96" />
          {BOX.map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="4.5" />
          ))}
        </g>
      ) : (
        <g>
          <path d="M36 22 20 33M36 22l16 11" stroke="#9daac0" strokeWidth="4" />
          <circle cx="36" cy="21" r="10" fill="#d9534f" />
          <circle cx="20" cy="33" r="6.5" fill="#eaf0fa" />
          <circle cx="52" cy="33" r="6.5" fill="#eaf0fa" />
        </g>
      )}
    </svg>
  );
}
