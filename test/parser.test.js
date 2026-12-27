'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse, connectName } = require('../src/parser.js');

const params = (b) => b.items.filter((i) => i.kind === 'param').map((i) => [i.name, i.value, i.disabled]);

test('пример homelab', () => {
  const { blocks, errors } = parse(`# Домашний сервер
Host homelab
  HostName 192.0.2.10
  Port 2222
  User alex
  IdentityFile /Users/alex/.ssh/id_homelab
  #ProxyCommand none
`);
  assert.equal(errors.length, 0);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].title, 'Домашний сервер');
  assert.deepEqual(blocks[0].patterns, ['homelab']);
  assert.deepEqual(params(blocks[0]), [
    ['HostName', '192.0.2.10', false], ['Port', '2222', false], ['User', 'alex', false],
    ['IdentityFile', '/Users/alex/.ssh/id_homelab', false], ['ProxyCommand', 'none', true]]);
  assert.equal(connectName(blocks[0]), 'homelab');
});

test('выключенный параметр перед следующим Host не становится его заголовком', () => {
  const { blocks } = parse('Host a\n  Port 1\n  #ProxyCommand none\n# Второй\nHost b\n  Port 2');
  assert.deepEqual(params(blocks[0]), [['Port', '1', false], ['ProxyCommand', 'none', true]]);
  assert.equal(blocks[1].title, 'Второй');
});

test('заголовок, похожий на параметр, остаётся заголовком', () => {
  const { blocks } = parse('# User server\nHost a\n  Port 1\n\n# Host for work\nHost b\n  Port 2');
  assert.deepEqual(blocks.map((b) => b.title), ['User server', 'Host for work']);
});

test('CRLF, BOM, табуляция, регистр, знак равенства, кавычки, хвостовой комментарий', () => {
  const { blocks } = parse('\uFEFFhost  a\r\n\thostname=example.com\r\n\tPORT = 22 # порт\r\n\tIdentityFile "C:\\Users\\My Name\\key"\r\n');
  assert.deepEqual(params(blocks[0]), [
    ['HostName', 'example.com', false], ['Port', '22', false], ['IdentityFile', 'C:\\Users\\My Name\\key', false]]);
  assert.equal(blocks[0].items[1].note, 'порт');
});

test('общие параметры, маски, Match и несколько имён', () => {
  const { blocks } = parse('Include ~/x\nServerAliveInterval 60\n\nHost a b *.c !d\n  User u\nMatch host x exec "test 1"\n  User z\nHost *\n  User q');
  assert.deepEqual(blocks.map((b) => b.type), ['global', 'host', 'match', 'host']);
  assert.deepEqual(blocks[1].patterns, ['a', 'b', '*.c', '!d']);
  assert.equal(connectName(blocks[1]), 'a');
  assert.equal(blocks[2].condition, 'host x exec "test 1"');
  assert.equal(connectName(blocks[3]), '');
});

test('целиком закомментированный блок', () => {
  const { blocks } = parse('Host a\n  Port 1\n\n# Старый\n#Host old\n#  HostName 1.2.3.4\n#  Port 5\n\n# Новый\nHost b\n  Port 2');
  assert.deepEqual(blocks.map((b) => [b.title, b.patterns[0], b.disabled]),
    [['', 'a', false], ['Старый', 'old', true], ['Новый', 'b', false]]);
  assert.equal(blocks[1].items.length, 2);
  assert.equal(blocks[0].items.length, 1);
  assert.equal(connectName(blocks[1]), '');
});

test('многострочный и украшенный заголовок', () => {
  const { blocks } = parse('##########\n# --- Работа ---\n# через VPN\n##########\nHost a\n  Port 1');
  assert.equal(blocks[0].title, 'Работа');
  assert.equal(blocks[0].description, 'через VPN');
});

test('решётка в команде сохраняется, ошибка в строке не ломает разбор', () => {
  const { blocks, errors } = parse('Host a\n  ProxyCommand sh -c "x" # y\n  Port\n  User u');
  assert.equal(blocks[0].items[0].value, 'sh -c "x" # y');
  assert.deepEqual(errors, [{ line: 3, text: 'Port' }]);
  assert.equal(blocks[0].items[1].value, 'u');
});

test('пустой файл', () => assert.deepEqual(parse('').blocks, []));
