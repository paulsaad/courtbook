// Journeys run in file-name order, always: jest's default order follows earlier timings, so a journey that changes a
// shared fixture (a block, a message) could run before one that expects it untouched. Order is part of the fixture plan.
const Sequencer = require("@jest/test-sequencer").default;
module.exports = class ByName extends Sequencer {
  sort(tests) { return [...tests].sort((a, b) => a.path.localeCompare(b.path)); }
  shard(tests, o) { return super.shard(tests, o); }
};
