// Help: the guide, the reference checks of both kinds and what this build is, behind three tabs.
import type { ReactNode } from "react";
import type { Edition } from "@bstudio/contracts";
import { DocumentationLayout } from "@bstudio/ui";
import "./help.css";

export type HelpTab = "guide" | "reference" | "about";

const TABS: readonly { id: HelpTab; label: string; href: string }[] = [
  { id: "guide", label: "Guide", href: "/docs" },
  { id: "reference", label: "Reference checks", href: "/docs?tab=reference" },
  { id: "about", label: "About", href: "/about" },
];

export function HelpPage({ tab, children }: { readonly tab: HelpTab; readonly children: ReactNode }) {
  return (
    <DocumentationLayout heading="Help">
      <nav className="help-tabs" aria-label="Help">
        {TABS.map((t) => (
          <a key={t.id} href={t.href} aria-current={t.id === tab ? "page" : undefined}>
            {t.label}
          </a>
        ))}
      </nav>
      {children}
    </DocumentationLayout>
  );
}

const REFERENCES: readonly { edition: Edition; label: string; note: string }[] = [
  { edition: "materials", label: "Atoms in a box", note: "Forces and energies against known values, a tutorial and example input files." },
  { edition: "quantum", label: "Molecules", note: "Energies against an independent program, a tutorial and an example input file." },
];

export function ReferenceChecks({ editions }: { readonly editions: ReadonlySet<Edition> }) {
  return (
    <HelpPage tab="reference">
      <p>Every build measures the engines against values computed elsewhere. Choose a kind to see each check.</p>
      <ul className="help-kinds">
        {REFERENCES.filter((r) => editions.has(r.edition)).map((r) => (
          <li key={r.edition}>
            <a href={`/${r.edition}/reference`}>{r.label}</a>
            <span>{r.note}</span>
          </li>
        ))}
      </ul>
    </HelpPage>
  );
}
