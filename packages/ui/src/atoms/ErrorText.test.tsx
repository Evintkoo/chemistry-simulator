import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { ErrorText } from "./ErrorText.tsx";

afterEach(cleanup);

test("is an alert with the given id", () => {
  const error = renderThemed(<ErrorText id="e">bad</ErrorText>).container.querySelector('[role="alert"]')!;
  expect([error.id, error.textContent]).toEqual(["e", "bad"]);
});
