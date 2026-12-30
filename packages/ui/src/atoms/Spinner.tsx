import "./atoms.css";

export function Spinner(p: { readonly label: string }) {
  return (
    <span role="status">
      <span className="ui-spinner" aria-hidden="true" />
      <span className="sr-only">{p.label}</span>
    </span>
  );
}
