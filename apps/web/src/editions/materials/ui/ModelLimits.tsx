// Model limits shown with every result (FR-9): the edition's sentences and the manifest's own, verbatim.
import { limits } from "../content.ts";

export function ModelLimits({ limitations }: { readonly limitations: readonly string[] }) {
  return (
    <section aria-label="Model limits">
      <h3>Model limits</h3>
      <ul className="ui-num-list">
        {[...new Set([...limitations, ...limits])].map((l) => <li key={l}>{l}</li>)}
      </ul>
    </section>
  );
}
