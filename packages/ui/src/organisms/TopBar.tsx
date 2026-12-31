import { Menu } from "../molecules/Menu.tsx";
import "./topbar.css";

export type TopBarLink = { readonly label: string; readonly href: string; readonly current: boolean };

export type TopBarProps = {
  /** The main places, left to right. */
  readonly links: readonly TopBarLink[];
  /** Help and preferences, at the far end. */
  readonly endLinks: readonly TopBarLink[];
  /** Shown only while something is running or waiting. */
  readonly running?: { readonly text: string; readonly href: string } | null;
};

function Links({ links }: { readonly links: readonly TopBarLink[] }) {
  return (
    <ul>
      {links.map((l) => (
        <li key={l.href}>
          <a href={l.href} aria-current={l.current ? "page" : undefined}>
            {l.label}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** The one bar above every page. On a phone the links move into "Menu". */
export function TopBar(p: TopBarProps) {
  return (
    <div className="ui-topbar">
      <div className="ui-topbar-menu">
        <Menu label="Menu" trigger="Menu" align="start" items={[...p.links, ...p.endLinks].map((l) => ({ id: l.href, label: l.label, href: l.href, current: l.current }))} />
      </div>
      <a className="ui-topbar-brand" href="/" aria-label="B-Studio home">
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
          <ellipse cx="12" cy="12" rx="10.5" ry="4.2" />
          <ellipse cx="12" cy="12" rx="10.5" ry="4.2" transform="rotate(60 12 12)" />
          <ellipse cx="12" cy="12" rx="10.5" ry="4.2" transform="rotate(-60 12 12)" />
          <circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none" />
        </svg>
        B-Studio
      </a>
      <nav aria-label="Main">
        <Links links={p.links} />
        <div className="ui-topbar-end">
          {p.running && (
            <a className="ui-topbar-running" href={p.running.href}>
              <span aria-hidden="true">●</span>
              {p.running.text}
            </a>
          )}
          <Links links={p.endLinks} />
        </div>
      </nav>
    </div>
  );
}
