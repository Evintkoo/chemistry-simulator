import { expect, test } from "vitest";
import config from "./main.ts";

test("stories cover the shared packages, the editions and the routes", () => {
  expect(config.stories).toEqual([
    "../../../packages/{ui,ui-science}/src/**/*.stories.tsx",
    "../src/editions/*/ui/**/*.stories.tsx",
    "../src/routes/**/*.stories.tsx",
  ]);
});
