import { Button } from "@bstudio/ui";
import "./update.css";

// The app never reloads by itself (FR-18).
export function UpdateBanner({ outdated, onRefresh }: { readonly outdated: boolean; onRefresh(): void }) {
  if (!outdated) return null;
  return (
    <div role="status" className="update-banner">
      A new version is available
      <Button variant="primary" onPress={onRefresh}>Refresh</Button>
    </div>
  );
}
