/// <reference types="vite/client" />
import { composeFeatures, type Feature } from "./feature.ts";

const found = import.meta.glob<{ default: Feature }>(["./features/*.tsx", "!./features/*.test.tsx"], { eager: true });

export default composeFeatures(found).module;
