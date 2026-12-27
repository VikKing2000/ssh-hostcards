'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
require('../src/i18n.js').setLanguage('ru');
const { run, macScript, winScript } = require('../src/terminal.js');

test('скрипт macOS выполняет команду в рабочей папке с трудным именем', { skip: process.platform === 'win32' }, () => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hostcards-test-')));
  const folder = path.join(base, "Мои 'файлы' $HOME");
  fs.mkdirSync(folder);
  const script = path.join(base, 'x.command');
  fs.writeFileSync(script, macScript('pwd > out.txt; printf "%s" "a b" >> out.txt', folder), { mode: 0o700 });
  const r = spawnSync(script, { env: { ...process.env, SHELL: '/usr/bin/true', TERM: 'xterm' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(folder, 'out.txt'), 'utf8'), `${folder}\na b`);
  assert.match(r.stdout, /\$ pwd > out\.txt/);
  fs.rmSync(base, { recursive: true });
});

test('скрипт Windows: CRLF и экранирование процента', () => {
  const s = winScript('ssh a%b', 'C:\\100% мой');
  assert.ok(s.includes('pushd "C:\\100%% мой" || exit /b 1\r\n@echo on\r\nssh a%%b\r\n'));
});

test('понятные отказы', async () => {
  const base = path.join(os.tmpdir(), 'hostcards-none');
  assert.match(await run('ssh a\nreboot', os.tmpdir(), base, 'darwin'), /недопустимые/);
  assert.match(await run('ssh a', '/нет/такой', base, 'darwin'), /не найдена/);
  assert.ok(!fs.existsSync(base));
});
