import { expect, it } from "vitest";
import { err, ok } from "@bstudio/domain-core";
import { networkError } from "@bstudio/web-client";
import { toViewState } from "./result.ts";

it("maps a polled reply to the three view states", () => {
  expect(toViewState({ isPending: true })).toEqual({ state: "loading" });
  expect(toViewState({ isPending: false, data: ok(3) })).toEqual({ state: "ready", value: 3 });
  expect(toViewState({ isPending: false, data: err(networkError()) })).toEqual({ state: "error", error: networkError() });
});
