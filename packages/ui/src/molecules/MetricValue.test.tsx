import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { MetricValue } from "./MetricValue.tsx";
const cases = [
  ["accepted", "Accepted"],
  ["partial", "Partial"],
  ["invalid", "Invalid"],
  ["nonconverged", "Not converged"],
  ["unavailable", "Not available"],
] as const;

afterEach(cleanup);

test.each(cases)("%s", (status, word) => {
  const text = renderThemed(<MetricValue label="E" value={2} unit="eV" status={status} />).container.textContent!;
  if (status === "accepted") {
    expect(text).toContain("2 eV");
    expect(text).not.toContain(word);
  } else if (status === "unavailable") {
    expect(text).toContain("—");
    expect(text).toContain(word);
    expect(text).not.toContain("2");
  } else {
    expect(text).toContain("2 eV");
    expect(text).toContain(word);
  }
});
