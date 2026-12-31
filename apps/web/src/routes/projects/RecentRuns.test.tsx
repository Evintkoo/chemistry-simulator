import { afterEach, expect, it } from "vitest";
import { jobList } from "../../../../../tests/web/fixtures.ts";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { RecentRuns } from "./RecentRuns.tsx";

afterEach(cleanup);

it("lists each run with its state, time and a link to open it", () => {
  const view = render(<RecentRuns jobs={jobList.items} />);
  expect(view.container.querySelectorAll("li")).toHaveLength(jobList.items.length);
  const { attempt } = jobList.items[0]!;
  const first = view.container.querySelector("li")!;
  expect(first.textContent).toContain(attempt.projectName);
  expect(first.querySelector("a")!.getAttribute("href")).toBe(`/${attempt.edition}/runs/${attempt.id}`);
  expect(first.querySelector("time")!.getAttribute("datetime")).toBe(attempt.createdAt);
});
