// Lists the modules of every output chunk, so that check_bundle.py can see what the initial load contains.
import type { Plugin } from "vite";

export function chunkModules(): Plugin {
  return {
    name: "bstudio-chunk-modules",
    generateBundle(_options, bundle) {
      const chunks: Record<string, string[]> = {};
      for (const file of Object.values(bundle)) {
        if (file.type === "chunk") chunks[file.fileName] = file.moduleIds.slice();
      }
      this.emitFile({ type: "asset", fileName: ".vite/chunk-modules.json", source: JSON.stringify(chunks) });
    },
  };
}
