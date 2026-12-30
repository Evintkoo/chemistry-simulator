import { afterEach, expect, test } from "vitest";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Pagination } from "./Pagination.tsx";

afterEach(cleanup);

test("only the available direction calls", () => {
  const calls: string[] = [];
  const { container } = renderThemed(<Pagination hasPrevious={false} hasNext onPrevious={() => calls.push("p")} onNext={() => calls.push("n")} />);
  const [previous, next] = container.querySelectorAll("button");
  expect(previous!.getAttribute("aria-disabled")).toBe("true");
  previous!.click();
  next!.click();
  expect(calls).toEqual(["n"]);
});
