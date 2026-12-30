import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ValidityBadge } from "./ValidityBadge.tsx";
const cases = [
  ["accepted", "Accepted"],
  ["partial", "Partial"],
  ["invalid", "Invalid"],
  ["nonconverged", "Not converged"],
  ["unavailable", "Not available"],
] as const;

afterEach(cleanup);

test.each(cases)("%s reads %s", (status, word) => {
  expect(renderThemed(<ValidityBadge status={status} />).container.textContent).toContain(word);
});
