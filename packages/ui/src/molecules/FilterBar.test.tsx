import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { FilterBar } from "./FilterBar.tsx";

afterEach(cleanup);

test("search, segments and lists report what was chosen", async () => {
  const seen: string[] = [];
  const options = [{ value: "", label: "All" }, { value: "materials", label: "Box" }];
  const { container } = renderThemed(
    <FilterBar search={{ label: "Search", value: "", onChange: (v) => seen.push(v) }}
      segments={[{ label: "Kind", value: "", options, onChange: (v) => seen.push(v) }]}
      picks={[{ label: "Show", value: "", options, onChange: (v) => seen.push(v) }]}>
      <button type="button">Select</button>
    </FilterBar>,
  );
  await userEvent.fill(container.querySelector('input[aria-label="Search"]')!, "w");
  await userEvent.click(container.querySelectorAll('input[type="radio"]')[1]!);
  await userEvent.selectOptions(container.querySelector("select")!, "materials");
  expect(seen).toEqual(["w", "materials", "materials"]);
  expect(container.querySelector("select")!.labels![0]!.textContent).toBe("Show");
  expect(container.querySelector(".ui-filterbar-end")!.textContent).toBe("Select");
});
