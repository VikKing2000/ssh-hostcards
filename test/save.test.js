'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
require('../src/i18n.js').setLanguage('ru');
const { decode } = require('../src/decode.js');
const { saveConnection } = require('../src/save.js');

const form = { headLine: null, title: 'Дом', host: 'home', hostname: 'h.ru', user: 'me', params: [] };
function setup(t, bytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hostcards-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'config');
  fs.writeFileSync(file, bytes, { mode: 0o600 });
  return { file, dir, backups: path.join(dir, 'backups') };
}

test('запись сохраняет права, ссылку и копию прежнего файла', { skip: process.platform === 'win32' }, (t) => {
  const { file, dir, backups } = setup(t, 'Host a\n');
  const link = path.join(dir, 'link');
  fs.symlinkSync(file, link);
  assert.deepEqual(saveConnection(link, 'Host a\n', form, backups), { headLine: 2 });
  assert.equal(fs.readFileSync(file, 'utf8'), '# Дом\nHost home\n  HostName h.ru\n  User me\n\nHost a\n');
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const [copy] = fs.readdirSync(backups);
  assert.equal(fs.readFileSync(path.join(backups, copy), 'utf8'), 'Host a\n');
});

test('кодировка и метка BOM остаются прежними', (t) => {
  const cp1251 = Buffer.concat([Buffer.from([0x23, 0x20, 0xc4, 0xee, 0xec]), Buffer.from('\nHost a\n')]);
  const one = setup(t, cp1251);
  assert.ok(saveConnection(one.file, '', form, one.backups).headLine);
  const saved = fs.readFileSync(one.file);
  assert.deepEqual(saved.subarray(-cp1251.length), cp1251);
  assert.match(decode(saved), /^# Дом\nHost home/);
  assert.match(saveConnection(one.file, '', { ...form, host: 'b', title: 'Дом 🏠' }, one.backups).error, /1251/);

  const two = setup(t, '\uFEFFHost a\n');
  assert.ok(saveConnection(two.file, '', form, two.backups).headLine);
  assert.match(fs.readFileSync(two.file, 'utf8'), /^\uFEFF# Дом\n[^\uFEFF]*$/);
});

test('правка не пишется поверх чужих изменений', (t) => {
  const { file, backups } = setup(t, '# a\n# b\nHost a\n  User u\n');
  const answer = saveConnection(file, '# a\nHost a\n  User u\n', { ...form, headLine: 2 }, backups);
  assert.match(answer.error, /изменился/);
  assert.equal(fs.readFileSync(file, 'utf8'), '# a\n# b\nHost a\n  User u\n');
});
