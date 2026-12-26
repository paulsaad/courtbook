// UX preview harness (Aux, 26 Dec): renders real app components with react-native-web into jsdom and writes the page
// HTML, which preview.mjs screenshots in Chrome at phone sizes. Local tool only: react-native-web is installed with
// `npm install --no-save` (never in package.json, so no native input or fingerprint changes). Not part of CI.
const base = require("../../package.json").jest;
module.exports = {
  preset: "jest-expo/web",
  rootDir: "../..",
  moduleNameMapper: { ...base.moduleNameMapper, "^@react-native/assets-registry/registry$": "react-native-web/dist/modules/AssetRegistry" },
  modulePaths: base.modulePaths,
  setupFiles: ["<rootDir>/jest.setup-env.js", "<rootDir>/scripts/ux-preview/setup.ts"],
  setupFilesAfterEnv: ["<rootDir>/scripts/ux-preview/mocks.tsx"],
  transform: { "\\.(png|jpe?g|webp)$": "<rootDir>/scripts/ux-preview/imageTransform.js", ...require("jest-expo/web/jest-preset").transform },
  testMatch: ["<rootDir>/scripts/ux-preview/screens/**/*.preview.tsx"],
};
