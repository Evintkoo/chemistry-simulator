import type { PaginationProps } from "@bstudio/contracts";
import { Button } from "../atoms/Button.tsx";
import "./molecules.css";

export function Pagination(p: PaginationProps) {
  return (
    <nav className="ui-row" aria-label="Pagination">
      <Button variant="secondary" disabled={!p.hasPrevious} onPress={p.onPrevious}>
        Previous
      </Button>
      <Button variant="secondary" disabled={!p.hasNext} onPress={p.onNext}>
        Next
      </Button>
    </nav>
  );
}
