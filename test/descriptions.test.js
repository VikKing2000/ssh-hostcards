'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { KEYWORDS } = require('../src/parser.js');

test('пояснение есть у каждого параметра из списка', () => {
  globalThis.window = {};
  require('../src/descriptions.js');
  const missing = KEYWORDS.filter((k) => !['Host', 'Match'].includes(k) && !window.DESCRIPTIONS[k.toLowerCase()]);
  assert.deepEqual(missing, []);
});
