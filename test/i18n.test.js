'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const i18n = require('../src/i18n.js');
const { KEYWORDS } = require('../src/parser.js');

const SRC = path.join(__dirname, '..', 'src');
const { LANGUAGES, LOCALES } = i18n;
const holes = (text) => [...new Set(JSON.stringify(text).match(/\{\w+\}/g) || [])].sort();

test('во всех языках одни и те же тексты и подстановки', () => {
  for (const lang of LANGUAGES) {
    assert.deepEqual(Object.keys(LOCALES[lang].ui), Object.keys(LOCALES.ru.ui), lang);
    assert.deepEqual(Object.keys(LOCALES[lang].params), Object.keys(LOCALES.ru.params), lang);
    for (const [key, text] of Object.entries(LOCALES[lang].ui)) {
      assert.deepEqual(holes(text), holes(LOCALES.ru.ui[key]), `${lang} ${key}`);
      assert.ok(typeof text === 'object' || text.trim(), `${lang} ${key}`);
      if (lang !== 'ru') assert.doesNotMatch(JSON.stringify(text), /\p{Script=Cyrillic}/u, `${lang} ${key}`);
    }
  }
});

test('пояснение есть у каждого параметра на каждом языке', () => {
  for (const lang of LANGUAGES) {
    const missing = KEYWORDS.filter((k) => !['Host', 'Match'].includes(k) && !LOCALES[lang].params[k.toLowerCase()]);
    assert.deepEqual(missing, [], lang);
  }
});

test('каждый ключ в коде есть в словаре, лишних ключей нет', () => {
  const code = fs.readdirSync(SRC).filter((f) => /\.(js|html)$/.test(f))
    .map((f) => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n');
  const used = new Set([...code.matchAll(/(?:\bt\(|\? |: )'([a-z]+\.\w+)'|(?:data-t="|=)([a-z]+\.\w+)/g)].map((m) => m[1] || m[2])
    .filter((k) => !k.endsWith('.js') && !k.endsWith('.css')));
  const known = Object.keys(LOCALES.ru.ui);
  for (const m of code.matchAll(/\bt\('([^']+)'/g)) assert.ok(known.includes(m[1]), m[1]);
  for (const m of code.matchAll(/data-t(?:-attr)?="([^"]+)"/g)) {
    for (const key of m[1].split(' ').map((p) => p.split('=').pop())) assert.ok(known.includes(key), key);
  }
  assert.deepEqual(known.filter((k) => !used.has(k) && !/^(save|read)\.E/.test(k)), []);
});

test('выбор языка системы и формы числа', () => {
  assert.equal(i18n.detect(['de-AT', 'en-US']), 'de');
  assert.equal(i18n.detect(['fr-FR', 'zh-Hans-CN']), 'zh');
  assert.equal(i18n.detect(['fr-FR']), 'en');
  const count = (lang) => [1, 3, 5, 21].map((n) => { i18n.setLanguage(lang); return i18n.t('list.count', { n }); });
  assert.deepEqual(count('ru'), ['1 карточка', '3 карточки', '5 карточек', '21 карточка']);
  assert.deepEqual(count('de'), ['1 Karte', '3 Karten', '5 Karten', '21 Karten']);
  assert.deepEqual(count('zh'), ['1 张卡片', '3 张卡片', '5 张卡片', '21 张卡片']);
});
