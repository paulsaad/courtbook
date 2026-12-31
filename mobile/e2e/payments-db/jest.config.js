// Payment journeys (§2, 7 Dec): the app's real payment code (lib/payments.ts → PayController → HTTP) against the
// website's real payment engine (src/lib/payments: startFeePayment, feePaymentStatus, verify, sweep, reconciliation)
// served from this process on 127.0.0.1, against the LOCAL test database, with Main's provider-independent fake
// gateway (src/lib/payments/testing/fakeGateway.ts) as the provider. Not Whish. Not part of `npm test`.
//   bash e2e/payments-db/run.sh [stage]        (from mobile/)
const base = require("../journeys/jest.config.js");
module.exports = {
  ...base,
  testMatch: ["<rootDir>/e2e/payments-db/**/*.journey.tsx"],
  setupFiles: ["<rootDir>/e2e/payments-db/env.js"],
  setupFilesAfterEnv: [...base.setupFilesAfterEnv, "<rootDir>/e2e/payments-db/setup.ts"],
  // the website's own files (../src): their `import "server-only"` line removed (transform.js), then the usual transform
  transform: { "/src/lib/.+\\.tsx?$": "<rootDir>/e2e/payments-db/transform.js" },
  moduleNameMapper: {
    "^server-only$": "<rootDir>/e2e/payments-db/stubs/server-only.js",
    "^@/lib/report$": "<rootDir>/e2e/payments-db/stubs/report.js",
    "^@/(.*)$": "<rootDir>/../src/$1",
    ...(base.moduleNameMapper ?? {}),
  },
};
