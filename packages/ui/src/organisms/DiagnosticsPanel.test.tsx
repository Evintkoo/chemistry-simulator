import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { DiagnosticsPanel } from "./DiagnosticsPanel.tsx";

afterEach(cleanup);

const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name);

test("shows warnings, the error code and limitations", () => {
  const text = renderThemed(
    <DiagnosticsPanel warnings={[{ code: "w_drift", message: "Energy drifts" }]} errorCode="nonconverged" limitations={["Cutoff is not shifted"]} />,
  ).container.textContent!;
  for (const part of ["w_drift", "Energy drifts", "nonconverged", "Cutoff is not shifted"]) expect(text).toContain(part);
});
