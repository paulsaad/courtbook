// The website's error reports (src/lib/report.ts → Sentry) are not sent from tests: recorded here for assertions.
const sent = [];
module.exports = { sent, report: async (key, area, extra) => { sent.push({ key, area, ...(extra ?? {}) }); }, safeCode: (c) => c };
