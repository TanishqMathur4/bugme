import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: [".github/**", "**/dist/**", "**/coverage/**", "**/*.bundled_*"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ["**/*.{js,mjs,ts}"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["apps/demo-site/demo.js"],
    languageOptions: { globals: globals.browser },
  },
);
