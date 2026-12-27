'use strict';
// Открывает внешний терминал в рабочей папке и выполняет в нём одну команду.
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const DAY = 24 * 60 * 60 * 1000;

// Файл .command система сама открывает в терминале, выбранном по умолчанию.
function macScript(command, folder) {
  const q = (s) => `'${s.replace(/'/g, "'\\''")}'`;
  return [
    '#!/bin/sh',
    `cd -- ${q(folder)} || exit 1`,
    'clear',
    `printf '%s\\n\\n' ${q(`$ ${command}`)}`,
    "trap ':' INT", // Ctrl+C останавливает команду, но не закрывает окно
    command,
    'trap - INT',
    'exec "${SHELL:-/bin/zsh}" -l',
    '',
  ].join('\n');
}

function winScript(command, folder) {
  const q = (s) => s.replace(/%/g, '%%');
  return [
    '@echo off',
    'chcp 65001 >nul',
    `pushd "${q(folder)}" || exit /b 1`,
    '@echo on',
    q(command),
    '@echo off',
    '',
  ].join('\r\n');
}

function cleanOld(base) {
  let names = [];
  try { names = fs.readdirSync(base); } catch { return; }
  for (const name of names) {
    const dir = path.join(base, name);
    try {
      if (Date.now() - fs.statSync(dir).mtimeMs > 7 * DAY) fs.rmSync(dir, { recursive: true, force: true });
    } catch { /* удалится в другой раз */ }
  }
}

function run(command, folder, base, platform = process.platform) {
  // eslint-disable-next-line no-control-regex
  if (!command.trim() || /[\x00-\x1f\x7f]/.test(command)) return Promise.resolve('Команда содержит недопустимые символы.');
  const windows = platform === 'win32';
  if (!windows && platform !== 'darwin') return Promise.resolve('Терминал открывается только на macOS и Windows.');
  try {
    if (!fs.statSync(folder).isDirectory()) throw new Error();
  } catch {
    return Promise.resolve(`Рабочая папка не найдена: ${folder}`);
  }

  cleanOld(base);
  let dir;
  try {
    fs.mkdirSync(base, { recursive: true });
    dir = fs.mkdtempSync(path.join(base, 'run-'));
    fs.writeFileSync(path.join(dir, windows ? 'hostcards.cmd' : 'hostcards.command'),
      windows ? winScript(command, folder) : macScript(command, folder), { mode: 0o700 });
  } catch (e) {
    return Promise.resolve(`Не удалось подготовить запуск: ${e.message}`);
  }

  return new Promise((resolve) => {
    if (windows) {
      const child = spawn('cmd.exe', ['/d /c start "HostCards" cmd.exe /k .\\hostcards.cmd'],
        { cwd: dir, windowsVerbatimArguments: true, stdio: 'ignore' });
      child.once('error', (e) => resolve(`Не удалось открыть терминал: ${e.message}`));
      child.once('exit', (code) => resolve(code ? 'Не удалось открыть терминал.' : ''));
    } else {
      execFile('/usr/bin/open', [path.join(dir, 'hostcards.command')],
        (e) => resolve(e ? `Не удалось открыть терминал: ${e.message}` : ''));
    }
  });
}

module.exports = { run, macScript, winScript };
