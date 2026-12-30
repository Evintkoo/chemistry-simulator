import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../testdata/render.tsx";
import { IconButton } from "./IconButton.tsx";

afterEach(cleanup);

test("click and keyboard press once each", async () => {
  const calls: number[] = [];
  const button = renderThemed(<IconButton variant="ghost" label="Run" icon="▶" onPress={() => calls.push(1)}  />).container.querySelector("button")!;
  await userEvent.click(button);
  await userEvent.keyboard("{Enter}");
  await userEvent.keyboard(" ");
  expect(calls).toHaveLength(3);
  expect(button.getAttribute("aria-label") ?? button.textContent).toBe("Run");
});

test("busy marks the button and ignores click and Enter", async () => {
  const calls: number[] = [];
  const button = renderThemed(<IconButton variant="ghost" label="Run" icon="▶" onPress={() => calls.push(1)} busy />).container.querySelector("button")!;
  expect(button.getAttribute("aria-busy")).toBe("true");
  button.click();
  button.focus();
  await userEvent.keyboard("{Enter}");
  expect(calls).toEqual([]);
});

test("the reason for being disabled is linked", () => {
  const calls: number[] = [];
  const { container } = renderThemed(<IconButton variant="ghost" label="Run" icon="▶" onPress={() => calls.push(1)} disabled disabledReason="Server not reachable" />);
  const button = container.querySelector("button")!;
  const id = button.getAttribute("aria-describedby")!;
  expect(document.getElementById(id)!.textContent).toBe("Server not reachable");
  button.click();
  expect(calls).toEqual([]);
});
