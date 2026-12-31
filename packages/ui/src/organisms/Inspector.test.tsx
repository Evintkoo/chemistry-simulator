import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { Inspector, InspectorSection } from "./Inspector.tsx";

afterEach(cleanup);

test("sections are named regions; a collapsible one folds", async () => {
  const opened: boolean[] = [];
  const { container } = renderThemed(
    <Inspector label="Inspector">
      <InspectorSection title="Setup" actions={<button type="button">Reset</button>}>fields</InspectorSection>
      <InspectorSection title="More" collapsible onToggle={(o) => opened.push(o)}>hidden</InspectorSection>
    </Inspector>,
  );
  expect(container.querySelector('[role="group"]')!.getAttribute("aria-label")).toBe("Inspector");
  expect(container.querySelector("section h2")!.textContent).toBe("Setup");
  const details = container.querySelector("details")!;
  expect(details.open).toBe(false);
  await userEvent.click(details.querySelector("summary")!);
  await expect.poll(() => opened).toEqual([true]);
});
