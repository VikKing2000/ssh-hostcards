'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { decode } = require('../src/decode.js');

test('кодировки', () => {
  assert.equal(decode(Buffer.from('# Дом')), '# Дом');
  assert.equal(decode(Buffer.from([0x23, 0x20, 0xc4, 0xee, 0xec])), '# Дом');
  assert.equal(decode(Buffer.from('\uFEFF# Дом', 'utf16le')), '# Дом');
  assert.equal(decode(Buffer.from([1, 0, 2])), null);
});
