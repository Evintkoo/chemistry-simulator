/// <reference types="vite/client" />
import { buildRegistry, type EditionModule } from "./editionRegistry.ts";
const found = import.meta.glob<{ default: EditionModule }>("../editions/*/index.ts", { eager: true });
export const editionModules = buildRegistry(found);
