"use strict";

const assert = require("node:assert/strict");

// Apply only to copies served by a localhost test harness.
function enableShardedWritesForTest(source) {
  const declaration = /^const MCAP_SHARDED_WRITES_ACTIVE = [^;\r\n]+;\r?$/gm;
  assert.equal([...source.matchAll(declaration)].length, 1, "Expected one sharded write switch");
  return source.replace(declaration, "const MCAP_SHARDED_WRITES_ACTIVE = true;");
}

module.exports = {enableShardedWritesForTest};
