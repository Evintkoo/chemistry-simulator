import { afterEach, expect, it } from "vitest";
import { jobList } from "../../../../../tests/web/fixtures.ts";
import { cleanup, render } from "../../../../../packages/ui/src/testdata/render.tsx";
import { HomeView } from "./Home.tsx";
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

it("the start page leaves the section out while nothing has run", () => {
  const none = () => {};
  const view = render(
    <HomeView starters={[]} projects={[]} retentionDays={30} recent={[]} search={{ q: "", archived: false, deleted: false }}
      network={{ status: "live", lastConfirmedAt: 0 }} loadError={null} actionError={null} nextCursor={null} onSearch={none}
      onStart={none} onCreate={none} onReload={none} onOpen={none} onRename={none} onDuplicate={none} onArchive={none}
      onDelete={none} onRestore={none} />,
  );
  expect(view.container.textContent).not.toContain("Recent runs");
  expect(view.container.textContent).toContain("No projects");
});
