import { expect, test } from "vitest";
import config from "./main.ts";

test("stories cover the shared packages, the editions and the routes", () => {
  expect(config.stories).toEqual([
    "../../../packages/{ui,ui-science}/src/**/*.stories.tsx",
    "../src/editions/*/ui/**/*.stories.tsx",
    "../src/routes/**/*.stories.tsx",
  ]);
});

test("keeps the aliases of the app and adds the test package", async () => {
  type Vite = { resolve: { alias: { find: unknown }[] } };
  const final = config.viteFinal as unknown as (vite: object) => Vite;
  expect(final({ resolve: { alias: [{ find: "a", replacement: "b" }] } }).resolve.alias).toHaveLength(2);
  expect(final({}).resolve.alias).toHaveLength(1);
});
