import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Link } from "./Link.tsx";

afterEach(cleanup);

test("is a link reachable by keyboard", async () => {
  const link = renderThemed(<Link href="/docs">Docs</Link>).container.querySelector("a")!;
  await userEvent.tab();
  expect(document.activeElement).toBe(link);
  expect(link.getAttribute("href")).toBe("/docs");
});
