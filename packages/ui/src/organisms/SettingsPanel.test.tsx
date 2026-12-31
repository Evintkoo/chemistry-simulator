import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { SettingsPanel } from "./SettingsPanel.tsx";

afterEach(cleanup);

const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name);

test("renders the four slots under headings", () => {
  const { container } = renderThemed(<SettingsPanel preferences="pp" storage="ss" retention="rr" diagnostics="dd" />);
  expect([...container.querySelectorAll("section")].map((s) => s.textContent)).toEqual(["Appearancepp", "Storagess", "Deleted simulationsrr", "Diagnosticsdd"]);
});
