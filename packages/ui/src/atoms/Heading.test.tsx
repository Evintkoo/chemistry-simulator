import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Heading } from "./Heading.tsx";

afterEach(cleanup);

test.each([1, 2, 3, 4] as const)("level %s", (level) => {
  expect(renderThemed(<Heading level={level}>T</Heading>).container.querySelector(`h${level}`)!.textContent).toBe("T");
});
