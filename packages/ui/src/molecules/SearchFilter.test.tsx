import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { SearchFilter } from "./SearchFilter.tsx";

afterEach(cleanup);

test("reports the query and the chosen filter", async () => {
  const calls: unknown[] = [];
  const options = [{ value: "", label: "Any" }, { value: "failed", label: "Failed" }];
  const { container } = renderThemed(
    <SearchFilter query="" filters={[{ id: "state", label: "State", value: "", options }]} onQuery={(q) => calls.push(q)} onFilter={(id, v) => calls.push([id, v])} />,
  );
  await userEvent.fill(container.querySelector("input")!, "lj");
  await userEvent.selectOptions(container.querySelector("select")!, "failed");
  expect(calls).toEqual(["lj", ["state", "failed"]]);
});
