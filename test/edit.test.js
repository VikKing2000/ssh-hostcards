'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../src/parser.js');
const { read, apply } = require('../src/edit.js');

const FILE = `Include ~/.orbstack/ssh/config
ServerAliveInterval 60

# --- Дом ---
# второй этаж
Host home h2   # малина
\tHostName=192.0.2.10
\tport 22 # порт
\tUser "alex"
\t#ProxyCommand none
\tIdentityFile "~/my keys/id"

# просто заметка

#Host old
#  HostName 1.2.3.4

Host bare
  User root
Match host x
  User z
Host *
  Compression yes
`;
const open = (text, name) => read(text, parse(text).blocks.find((b) => b.patterns.includes(name)));
const blank = (extra) => ({ headLine: null, title: 'Новый', host: 'new', hostname: '10.0.0.1', user: 'me', params: [], ...extra });
const done = (r) => { assert.equal(r.error, undefined); return r.text; };

test('новый блок в начале файла', () => {
  const text = '# Старый\nHost a\n    User u\n';
  const r = apply(text, blank({ params: [{ name: 'IdentityFile', value: '~/my key' }] }));
  assert.equal(done(r), '# Новый\nHost new\n    HostName 10.0.0.1\n    User me\n    IdentityFile "~/my key"\n\n' + text);
  assert.equal(r.headLine, 2);
});

test('новый блок не забирает общие параметры', () => {
  const r = apply(FILE, blank());
  assert.equal(done(r), FILE.replace('Interval 60\n', 'Interval 60\n\n# Новый\nHost new\n\tHostName 10.0.0.1\n\tUser me\n'));
  assert.equal(parse(r.text).blocks[0].items.length, 2);
});

test('новый блок: пустой файл, нет перевода строки в конце, CRLF', () => {
  assert.equal(done(apply('', blank())), '# Новый\nHost new\n  HostName 10.0.0.1\n  User me\n');
  assert.equal(done(apply('Port 1', blank())), 'Port 1\n\n# Новый\nHost new\n  HostName 10.0.0.1\n  User me');
  assert.equal(done(apply('Host a\r\n User u\r\n', blank())), '# Новый\r\nHost new\r\n HostName 10.0.0.1\r\n User me\r\n\r\nHost a\r\n User u\r\n');
});

test('сохранение без изменений не меняет файл', () => {
  const text = FILE.replace('Host bare\n', '# t\nHost bare\n  HostName "b.ru"\n');
  for (const name of ['home', 'bare']) assert.equal(done(apply(text, open(text, name))), text);
});

test('правка меняет только свои строки, пробелы, ключи и комментарии рядом остаются', () => {
  const form = open(FILE, 'home');
  assert.equal(form.hostname, '192.0.2.10');
  assert.deepEqual(form.params.map((p) => p.value), ['22', '~/my keys/id']);
  form.title = 'Дача';
  form.host = 'dacha h2';
  form.user = 'pi';
  form.hostname = 'pi.local';
  form.params[0].value = '2222';
  form.params.splice(1, 1);
  form.params.push({ name: 'ForwardAgent', value: 'yes' });
  assert.equal(done(apply(FILE, form)), FILE
    .replace('--- Дом ---', '--- Дача ---').replace('Host home h2', 'Host dacha h2').replace('"alex"', '"pi"')
    .replace('192.0.2.10', 'pi.local').replace('port 22 #', 'port 2222 #')
    .replace('\tIdentityFile "~/my keys/id"\n', '\tForwardAgent yes\n'));
});

test('комментарий и адрес добавляются карточке, у которой их не было', () => {
  const r = apply(FILE, { ...open(FILE, 'bare'), title: 'Голый', hostname: 'b.ru' });
  assert.equal(done(r), FILE.replace('Host bare\n  User root\n', '# Голый\nHost bare\n  User root\n  HostName b.ru\n'));
  assert.equal(parse(r.text).blocks.find((b) => b.headLine === r.headLine).title, 'Голый');
});

test('смена параметра в строке и файл без перевода строки в конце', () => {
  const text = '# t\nHost a\n  HostName h\n  User u\n  ProxyJump b';
  const form = open(text, 'a');
  form.params[0].name = 'ProxyCommand';
  form.params[0].value = 'nc %h %p # x';
  form.params.push({ name: 'Port', value: '1' });
  assert.equal(done(apply(text, form)), '# t\nHost a\n  HostName h\n  User u\n  ProxyCommand nc %h %p # x\n  Port 1');
});

test('обязательные поля', () => {
  for (const field of ['title', 'host', 'hostname', 'user']) assert.equal(apply('', blank({ [field]: ' ' })).field, field);
  assert.equal(apply('', blank({ params: [{ name: 'Port', value: '' }] })).field, 0);
  const all = { ...open(FILE, '*'), title: 'Все' };
  assert.equal(done(apply(FILE, all)), FILE.replace('Host *', '# Все\nHost *'));
});

test('ввод, который испортил бы файл, отклоняется', () => {
  assert.equal(apply(FILE, blank({ host: 'home' })).field, 'host');
  for (const host of ['a\nPort 1', '#a', '-oX', 'a "b', 'a # b']) assert.equal(apply('', blank({ host })).field, 'host', host);
  for (const hostname of ['a b', 'a # b', 'a\nPort 1', 'a"b']) assert.equal(apply('', blank({ hostname })).field, 'hostname', hostname);
  for (const title of ['---', 'Port=22', 'a\nHost b']) assert.equal(apply('', blank({ title })).field, 'title', title);
  for (const value of ['22 # x', '= 22', '"22', '1\nHost b']) {
    assert.equal(apply('', blank({ params: [{ name: 'Port', value }] })).field, 0, value);
  }
  assert.equal(apply('', blank({ params: [{ name: 'Host', value: 'x' }] })).field, 0);
  assert.ok(apply(FILE, { ...open(FILE, 'home'), headLine: 15 }).error, 'закомментированный блок');
});
