// The 100 seeded kills. Run by hand under heavy.py; no ci.steps.json names it.
import { stackConfig } from "../helpers/playwright.ts";

export default { ...stackConfig({ plan: 6, testDir: "." }), timeout: 7_200_000 };
