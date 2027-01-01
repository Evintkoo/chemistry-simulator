import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { expect, it } from "vitest";
import { chunkModules } from "./chunkModules.ts";

it("lists both modules under the entry chunk", async () => {
  const root = await mkdtemp(`${fileURLToPath(new URL("../../", import.meta.url))}probe-`);
  try {
    await writeFile(`${root}/index.html`, `<!doctype html><script type="module" src="./entry.ts"></script>`);
    await writeFile(`${root}/entry.ts`, `import "./style.css";\nimport { a } from "./other.ts";\nconsole.log(a);\n`);
    await writeFile(`${root}/style.css`, "body { margin: 0 }\n");
    await writeFile(`${root}/other.ts`, `console.log("other");\nexport const a = "a";\n`);
    await build({ root, configFile: false, logLevel: "silent", plugins: [chunkModules()], build: { manifest: true } });
    const chunks = JSON.parse(await readFile(`${root}/dist/.vite/chunk-modules.json`, "utf8")) as Record<string, string[]>;
    const manifest = JSON.parse(await readFile(`${root}/dist/.vite/manifest.json`, "utf8")) as Record<string, { file: string; isEntry?: boolean }>;
    const entry = Object.values(manifest).find((m) => m.isEntry);
    const modules = chunks[entry?.file ?? ""] ?? [];
    expect(modules.some((m) => m.endsWith("entry.ts") || m.endsWith("index.html"))).toBe(true);
    expect(modules.some((m) => m.endsWith("other.ts"))).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
