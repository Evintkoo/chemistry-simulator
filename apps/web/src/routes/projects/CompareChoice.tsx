import { DocumentationLayout } from "@bstudio/ui";

const KINDS = [
  { href: "/materials/compare", edition: "materials", label: "Compare atoms in a box", note: "Energy, temperature and structure of two or more runs." },
  { href: "/quantum/compare", edition: "quantum", label: "Compare molecules", note: "Energies and orbitals of two or more runs." },
] as const;

/** Runs are compared within one kind, so the kind is chosen first. */
export function CompareChoice({ editions }: { readonly editions: ReadonlySet<string> }) {
  return (
    <DocumentationLayout heading="Compare">
      <p>Choose what to compare.</p>
      <ul className="compare-kinds">
        {KINDS.filter((k) => editions.has(k.edition)).map((k) => (
          <li key={k.edition}>
            <a href={k.href}>{k.label}</a>
            <span>{k.note}</span>
          </li>
        ))}
      </ul>
    </DocumentationLayout>
  );
}
