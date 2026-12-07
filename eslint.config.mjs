import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // The React Native proof of concept has its own toolchain; linting it with
    // the Next.js config would report rules that do not apply to it.
    "mobile/**",
  ]),
  {
    // Google Cloud functions (ops/gcp): CommonJS for the Node runtime, deployed on their own, not part of the website
    files: ["ops/gcp/**/*.js"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
]);

export default eslintConfig;
