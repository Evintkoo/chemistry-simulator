import type { MetricValueProps } from "@bstudio/contracts";
import { MetricValue } from "@bstudio/ui";

/** A metric whose full-precision value stays readable in `data-value` (NFR-2). */
export function Scalar({ name, ...metric }: MetricValueProps & { readonly name: string }) {
  return (
    <div data-value={String(metric.value)} data-testid={name}>
      <MetricValue {...metric} />
      {metric.unit === "1" && <span className="sr-only">(1)</span>}
    </div>
  );
}
