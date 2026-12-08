// The website's server modules start with `import "server-only"` (a Next.js guard against browser bundles). The app's
// Babel preset refuses that import outright, so for the WEBSITE's own files (../src) in this Node test process that
// one line is removed, then the file goes through exactly the transform jest-expo gives the app's own files.
const [path, opts] = require("jest-expo/jest-preset").transform["\\.[jt]sx?$"];
const bj = require(path);
const base = (bj.default ?? bj).createTransformer(opts);
const strip = (src) => src.replace(/^import "server-only";\s*$/m, "");
module.exports = {
  process: (src, filename, o) => base.process(strip(src), filename, o),
  processAsync: base.processAsync ? (src, filename, o) => base.processAsync(strip(src), filename, o) : undefined,
  getCacheKey: (src, filename, o) => base.getCacheKey(strip(src), filename, o),
};
