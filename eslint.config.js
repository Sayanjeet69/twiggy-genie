import js from "@eslint/js";
import ts from "typescript-eslint";
export default [
  { ignores: ["dist/**", "data/**", "database/generated/**"] },
  js.configs.recommended,
  ...ts.configs.recommended,
];
