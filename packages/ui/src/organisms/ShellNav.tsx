import type { Edition, ShellNavProps } from "@bstudio/contracts";
import "../atoms/atoms.css";
import "./organisms.css";

const EDITIONS: readonly { id: Edition; label: string }[] = [
  { id: "materials", label: "Materials" },
  { id: "quantum", label: "Quantum" },
];

export function ShellNav(p: ShellNavProps) {
  return (
    <div className="ui-panel ui-nav">
      <div className="ui-row" role="group" aria-label="Edition">
        {EDITIONS.map((e) => (
          <button key={e.id} type="button" className="ui-btn" data-variant="secondary" data-size="sm" aria-pressed={p.edition === e.id} onClick={() => p.onEditionChange(e.id)}>
            {e.label}
          </button>
        ))}
      </div>
      <ul className="ui-plain">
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
