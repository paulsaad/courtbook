import { NOW } from "../fixtures";
jest.mock("expo-router", () => ({ router: { push() {}, back() {} }, Stack: { Screen: () => null } }));
jest.mock("../../../lib/testBuild", () => ({ TEST_BUILD: true }));
import { snapshot } from "../render";
const tag = process.env.UX_TAG ?? "now", lang = process.env.UX_LANG ?? "en";
beforeAll(() => { jest.useFakeTimers({ now: NOW, advanceTimers: true }); });
it("getstarted", async () => {
  const fs = require("node:fs");
  if (!fs.existsSync(require("node:path").join(__dirname, "../../../app/get-started.tsx"))) return;
  const C = require("../../../app/get-started").default;
  await snapshot(`getstarted-${tag}-${lang}`, <C />, 200);
});
