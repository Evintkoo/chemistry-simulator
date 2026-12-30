import type { Edition, ShellNavProps } from "@bstudio/contracts";
import "../atoms/atoms.css";
import "./organisms.css";

const EDITIONS: readonly { id: Edition; label: string }[] = [
  { id: "materials", label: "Materials" },
  { id: "quantum", label: "Quantum" },
];

export function ShellNav(p: ShellNavProps) {
  return (
    <div className="ui-nav">
      <a className="ui-brand" href="/" aria-label="B-Studio home">
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
          <ellipse cx="12" cy="12" rx="10.5" ry="4.2" />
          <ellipse cx="12" cy="12" rx="10.5" ry="4.2" transform="rotate(60 12 12)" />
          <ellipse cx="12" cy="12" rx="10.5" ry="4.2" transform="rotate(-60 12 12)" />
          <circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none" />
        </svg>
        B-Studio
      </a>
      <div className="ui-editions" role="group" aria-label="Edition">
        {EDITIONS.map((e) => (
          <button key={e.id} type="button" aria-pressed={p.edition === e.id} onClick={() => p.onEditionChange(e.id)}>
            {e.label}
          </button>
        ))}
      </div>
      <ul>
        {p.items.map((i) => (
          <li key={i.href}>
            <a href={i.href} aria-current={i.current ? "page" : undefined}>
              {i.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
