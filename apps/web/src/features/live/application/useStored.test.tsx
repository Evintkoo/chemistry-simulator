import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { ArtifactListResponse } from "@bstudio/contracts";
import { artifactListMd, attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import { cleanupApp, renderApp } from "../../../app/testdata/app.tsx";
import { useStored } from "./useStored.ts";

afterEach(cleanupApp);

function Probe({ list }: { readonly list: ArtifactListResponse | undefined }) {
  const stored = useStored(attemptSucceeded, list);
  return <p>{stored === null ? "nothing stored" : `curves ${stored.curves === null ? "none" : "read"}, speeds ${stored.speeds === null ? "none" : "read"}`}</p>;
}

it("shows nothing until the file list is there", async () => {
  const app = await renderApp(<Probe list={undefined} />);
  await expect.element(page.getByText("nothing stored")).toBeVisible();
  expect((await app.requests()).filter((r) => r.path.startsWith("/api/v1/artifacts"))).toEqual([]);
});

it("reads what the list holds; a list without curves or speeds gives neither", async () => {
  await renderApp(<Probe list={{ ...artifactListMd, artifacts: [] }} />);
  await expect.element(page.getByText("curves none, speeds none")).toBeVisible();
});
