// FR-14: a probe edition is found by the real registry file without editing any existing file.
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { expect, it } from "vitest";

const app = fileURLToPath(new URL("../../", import.meta.url));
const probe = `export default { edition: "materials", title: "Probe", summary: "", navItems: () => [], starters: [] };\n`;

it("finds a probe edition and ignores a directory without index.ts", async () => {
  const root = await mkdtemp(`${app}probe-`);
  try {
    await mkdir(`${root}/app`);
    await mkdir(`${root}/editions/materials`, { recursive: true });
    await mkdir(`${root}/editions/shared`);
    for (const file of ["editions.ts", "editionRegistry.ts"]) await copyFile(`${app}src/app/${file}`, `${root}/app/${file}`);
    await writeFile(`${root}/editions/materials/index.ts`, probe);
    await writeFile(`${root}/editions/shared/x.ts`, "export const x = 1;\n");
    const server = await createServer({ root, configFile: false, logLevel: "silent", server: { middlewareMode: true, ws: false } });
    try {
      const loaded = await server.ssrLoadModule("/app/editions.ts");
      expect([...(loaded.editionModules as Map<string, unknown>).keys()]).toEqual(["materials"]);
    } finally {
      await server.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
