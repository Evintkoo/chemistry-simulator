import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { useUrlSearch } from "./urlSearch.ts";
import { inRouter } from "./testdata/router.tsx";

afterEach(cleanup);

function Probe() {
  const [search, set] = useUrlSearch();
  return <button type="button" onClick={() => set({ frame: 3 })}>{JSON.stringify(search)}</button>;
}

it("keeps the other keys when one is written", async () => {
  const { element, history } = inRouter(<Probe />, "/?mode=euclidean");
  render(element);
  await page.getByRole("button").click();
  await expect.poll(() => history.location.search).toContain("frame=3");
  expect(history.location.search).toContain("mode=euclidean");
});
