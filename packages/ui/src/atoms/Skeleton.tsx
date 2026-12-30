import "./atoms.css";

export function Skeleton(p: { readonly label: string }) {
  return (
    <span role="status" className="ui-skeleton">
      <span className="sr-only">{p.label}</span>
    </span>
  );
}
