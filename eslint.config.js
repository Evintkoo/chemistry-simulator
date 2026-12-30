import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/dist/**", "**/generated/**", "**/.venv/**", ".claude/**", "docs/**", "release/**"] },
  js.configs.recommended,
  tseslint.configs.recommended,
);
