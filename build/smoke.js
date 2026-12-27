'use strict';
// Проверка готовой сборки: программа запускается, окно открывается, версия совпадает с package.json.
// Запуск: node build/smoke.js <исполняемый файл> [ключи Electron]
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { version } = require('../package.json');

const PORT = 9333;
const TIMEOUT = 90_000;
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function findWindow(isRunning) {
  const deadline = Date.now() + TIMEOUT;
  while (Date.now() < deadline) {
    if (!isRunning()) throw new Error('программа закрылась при запуске');
    try {
      const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = pages.find((p) => p.type === 'page' && p.url.endsWith('/index.html'));
      if (page) return page;
    } catch { /* ещё не запустилась */ }
    await pause(500);
  }
  throw new Error('окно не открылось');
}

function evaluate(page, expression) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    const timer = setTimeout(() => reject(new Error('окно не отвечает')), 15_000);
    socket.onerror = () => reject(new Error('нет связи с окном'));
    socket.onopen = () => socket.send(JSON.stringify({
      id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true },
    }));
    socket.onmessage = ({ data }) => {
      const { id, result } = JSON.parse(data);
      if (id !== 1) return;
      clearTimeout(timer);
      socket.close();
      if (!result || result.exceptionDetails) reject(new Error(`ошибка в окне: ${data}`));
      else resolve(result.result.value);
    };
  });
}

// Окно появляется раньше, чем загрузятся его скрипты, поэтому первые ответы могут быть с ошибкой.
async function evaluateWhenReady(page, expression) {
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      return await evaluate(page, expression);
    } catch (e) {
      if (Date.now() > deadline) throw e;
      await pause(500);
    }
  }
}

async function main() {
  const [file, ...flags] = process.argv.slice(2);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'hostcards-'));
  const child = spawn(path.resolve(file), [`--remote-debugging-port=${PORT}`, `--user-data-dir=${data}`, ...flags], { stdio: 'inherit' });
  let running = true;
  child.on('error', (e) => { running = false; console.error(e.message); });
  child.on('exit', () => { running = false; });
  try {
    const page = await findWindow(() => running);
    const shown = await evaluateWhenReady(page, 'api.about().then((a) => a.version)');
    if (shown !== version) throw new Error(`версия ${shown}, ожидалась ${version}`);
    console.log(`Запускается, версия ${shown}`);
  } finally {
    child.kill();
  }
}

main().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });
