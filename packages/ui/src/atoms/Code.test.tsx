import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Code } from "./Code.tsx";

afterEach(cleanup);

test("renders code", () => {
  expect(renderThemed(<Code>abc</Code>).container.querySelector("code")!.textContent).toBe("abc");
});
