import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Text } from "./Text.tsx";

afterEach(cleanup);

test("renders a paragraph, muted on request", () => {
  const { container } = renderThemed(<><Text>a</Text><Text muted>b</Text></>);
  expect([...container.querySelectorAll("p")].map((p) => p.className)).toEqual(["ui-text", "ui-muted"]);
});
