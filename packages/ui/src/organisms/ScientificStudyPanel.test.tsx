import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { study } from "../testdata/organisms.ts";
import { ScientificStudyPanel } from "./ScientificStudyPanel.tsx";

afterEach(cleanup);

const button = (root: ParentNode, name: string) => [...root.querySelectorAll("button")].find((b) => b.textContent === name);

test("lists every point, retries only unfinished ones and counts the excluded", async () => {
  const retried: number[] = [];
  const { container } = renderThemed(<ScientificStudyPanel {...study} onRetry={(i) => retried.push(i)} />);
  expect(container.querySelectorAll("li")).toHaveLength(2);
  expect(container.textContent).toContain("Excluded points: 1");
  expect(container.querySelectorAll("button")).toHaveLength(1);
  await userEvent.click(button(container, "Retry")!);
  expect(retried).toEqual([1]);
});

test("shows one state's points when asked", () => {
  const { container } = renderThemed(<ScientificStudyPanel {...study} filter={study.points[0]!.state} onRetry={() => {}} />);
  expect(container.querySelectorAll("li").length).toBeLessThan(study.points.length);
});
