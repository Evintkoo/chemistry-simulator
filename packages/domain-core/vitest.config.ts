import { defineProject } from "vitest/config";

export default defineProject({
  test: { name: "domain-core", include: ["src/**/*.test.ts"] },
});
