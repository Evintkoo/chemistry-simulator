import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import "../atoms/atoms.css";
import "./menu.css";

export type MenuItem = {
  readonly id: string;
  readonly label: string;
  onSelect?(): void;
  /** A link instead of a button. */
  readonly href?: string;
  readonly danger?: boolean;
  readonly disabled?: boolean;
  /** The link to the page on screen. */
  readonly current?: boolean;
};

export type MenuProps = {
  /** Accessible name of the button, for example "Actions for Water". */
  readonly label: string;
  /** What the button shows; "⋯" by default. */
  readonly trigger?: ReactNode;
  readonly items: readonly MenuItem[];
  readonly align?: "start" | "end";
  /** "primary" for the main action of a page; quiet by default. */
  readonly variant?: "primary" | "ghost";
};

/** A button that shows a short list of actions; Escape or leaving it closes the list. */
export function Menu(p: MenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);

  // The list stays on screen: it turns to the other side of the button when it would stick out.
  useLayoutEffect(() => {
    if (!open) return;
    // The list is there while open, and the root for as long as the menu is.
    const node = list.current!;
    const holder = root.current!;
    const start = p.align === "start";
    holder.dataset.align = start ? "start" : "end";
    const box = node.getBoundingClientRect();
    if (start ? box.right > document.documentElement.clientWidth : box.left < 0) holder.dataset.align = start ? "end" : "start";
  }, [open, p.align]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current!.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  return (
    <div
      ref={root}
      className="ui-popmenu"
      data-align={p.align ?? "end"}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          close();
        }
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button ref={button} type="button" className="ui-btn" data-variant={p.variant ?? "ghost"} aria-label={p.label} aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
        <span aria-hidden="true">{p.trigger ?? "⋯"}</span>
      </button>
      {open && (
        <ul ref={list} id={listId} className="ui-popmenu-list">
          {p.items.map((item) => (
            <li key={item.id}>
              {item.href !== undefined ? (
                <a href={item.href} aria-current={item.current ? "page" : undefined} onClick={() => setOpen(false)}>
                  {item.label}
                </a>
              ) : (
                <button
                  type="button"
                  data-danger={item.danger ? "" : undefined}
                  disabled={item.disabled}
                  onClick={() => {
                    close();
                    item.onSelect?.();
                  }}
                >
                  {item.label}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
