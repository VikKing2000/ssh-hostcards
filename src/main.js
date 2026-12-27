'use strict';
const { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { decode } = require('./decode.js');
const terminal = require('./terminal.js');
const { saveConnection } = require('./save.js');

const MAX_SIZE = 2 * 1024 * 1024;
const DEFAULT_CONFIG = path.join(os.homedir(), '.ssh', 'config');
const isMac = process.platform === 'darwin';

let win = null;
let currentPath = '';
let lastText = null;

const statePath = () => path.join(app.getPath('userData'), 'state.json');
function loadState() {
  try { return JSON.parse(fs.readFileSync(statePath(), 'utf8')); } catch { return {}; }
}
function saveState(changes) {
  try { fs.writeFileSync(statePath(), JSON.stringify({ ...loadState(), ...changes })); } catch { /* не критично */ }
}

// Рабочая папка: в ней открывается терминал. Пока не выбрана вручную, это ~/.ssh.
function workFolder() {
  const { workFolder: chosen } = loadState();
  if (chosen) return { path: chosen, isDefault: false };
  const sshDir = path.join(os.homedir(), '.ssh');
  return { path: fs.existsSync(sshDir) ? sshDir : os.homedir(), isDefault: true };
}
async function chooseFolder() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Рабочая папка',
    message: 'Выберите папку, в которой открывать терминал',
    buttonLabel: 'Выбрать',
    defaultPath: workFolder().path,
    properties: ['openDirectory', 'createDirectory', 'showHiddenFiles'],
  });
  if (!canceled && filePaths[0]) saveState({ workFolder: filePaths[0] });
  return workFolder();
}

const REASONS = {
  ENOENT: 'Файл не найден. Возможно, его переместили или удалили.',
  EACCES: 'Нет прав на чтение этого файла.',
  EPERM: 'Система не разрешила прочитать этот файл.',
  EISDIR: 'Это папка, а нужен файл config.',
};

function readConfig(file) {
  const base = { path: file, isDefault: path.resolve(file) === DEFAULT_CONFIG, home: os.homedir() };
  try {
    if (fs.statSync(file).size > MAX_SIZE) {
      return { ...base, error: 'Файл больше 2 МБ, это не похоже на конфиг SSH.' };
    }
    const text = decode(fs.readFileSync(file));
    if (text === null) return { ...base, error: 'Это не текстовый файл. Выберите файл config.' };
    if (/^-----BEGIN [A-Z ]*PRIVATE KEY-----/m.test(text)) {
      return { ...base, error: 'Это приватный ключ, а не конфиг. Его содержимое не показано.' };
    }
    return { ...base, text };
  } catch (e) {
    return { ...base, error: REASONS[e.code] || `Не удалось прочитать файл: ${e.message}` };
  }
}

function openFile(file) {
  currentPath = path.resolve(file);
  const result = readConfig(currentPath);
  lastText = result.text ?? null;
  if (!result.error) {
    saveState({ lastPath: currentPath });
    app.addRecentDocument(currentPath);
  }
  return result;
}

async function openDialog() {
  const sshDir = path.join(os.homedir(), '.ssh');
  const start = currentPath ? path.dirname(currentPath) : fs.existsSync(sshDir) ? sshDir : os.homedir();
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Открыть конфиг SSH',
    message: 'Выберите файл config',
    buttonLabel: 'Открыть',
    defaultPath: start,
    properties: ['openFile', 'showHiddenFiles'],
    filters: [{ name: 'Все файлы', extensions: ['*'] }],
  });
  if (!canceled && filePaths[0]) send(openFile(filePaths[0]));
}

function send(result) {
  if (win) win.webContents.send('config', result);
}
function reload() {
  if (currentPath) send(openFile(currentPath));
}
// Файл могли поправить в редакторе, пока окно было в фоне.
function reloadIfChanged() {
  if (!currentPath) return;
  const result = readConfig(currentPath);
  if ((result.text ?? null) !== lastText) {
    lastText = result.text ?? null;
    send(result);
  }
}

function initialFile() {
  const arg = process.argv.slice(1).find((a) => !a.startsWith('-') && path.resolve(a) !== app.getAppPath());
  if (arg) return arg;
  const { lastPath } = loadState();
  if (lastPath && fs.existsSync(lastPath)) return lastPath;
  return '';
}

function buildMenu() {
  const command = (name) => () => win && win.webContents.send('command', name);
  return Menu.buildFromTemplate([
    ...(isMac ? [{
      label: 'HostCards',
      submenu: [
        { role: 'about', label: 'О программе HostCards' }, { type: 'separator' },
        { role: 'hide', label: 'Скрыть HostCards' }, { role: 'hideOthers', label: 'Скрыть остальные' },
        { type: 'separator' }, { role: 'quit', label: 'Завершить HostCards' },
      ],
    }] : []),
    {
      label: 'Файл',
      submenu: [
        { label: 'Открыть…', accelerator: 'CmdOrCtrl+O', click: openDialog },
        { label: 'Новое соединение…', accelerator: 'CmdOrCtrl+N', click: command('new') },
        { label: 'Перечитать файл', accelerator: 'CmdOrCtrl+R', click: reload },
        { label: isMac ? 'Показать в Finder' : 'Показать в Проводнике', click: () => currentPath && shell.showItemInFolder(currentPath) },
        { type: 'separator' },
        isMac ? { role: 'close', label: 'Закрыть окно' } : { role: 'quit', label: 'Выход' },
      ],
    },
    {
      label: 'Правка',
      submenu: [
        { role: 'cut', label: 'Вырезать' }, { role: 'copy', label: 'Копировать' },
        { role: 'paste', label: 'Вставить' }, { role: 'selectAll', label: 'Выбрать всё' },
        { type: 'separator' },
        { label: 'Найти подключение', accelerator: 'CmdOrCtrl+F', click: command('search') },
      ],
    },
    {
      label: 'Вид',
      submenu: [
        { label: 'Развернуть все карточки', click: command('expand') },
        { label: 'Свернуть все карточки', click: command('collapse') },
        { type: 'separator' },
        { role: 'zoomIn', label: 'Крупнее' }, { role: 'zoomOut', label: 'Мельче' },
        { role: 'resetZoom', label: 'Обычный размер' },
      ],
    },
  ]);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1120, height: 760, minWidth: 760, minHeight: 480, title: 'HostCards', show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.once('ready-to-show', () => win.show());
  win.on('focus', reloadIfChanged);
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(__dirname, 'index.html'));
}

ipcMain.handle('start', () => {
  const file = currentPath || initialFile();
  return file ? openFile(file) : null;
});
ipcMain.handle('open', openDialog);
ipcMain.handle('reload', reload);
ipcMain.handle('save', (_e, file, before, form) => {
  if (file !== currentPath) return { error: 'Открыт уже другой файл.', field: '' };
  const answer = saveConnection(currentPath, before, form, path.join(app.getPath('userData'), 'backups'));
  return answer.error ? answer : { ...answer, config: openFile(currentPath) };
});
ipcMain.handle('folder', workFolder);
ipcMain.handle('choose-folder', chooseFolder);
ipcMain.handle('reset-folder', () => { saveState({ workFolder: '' }); return workFolder(); });
ipcMain.handle('run', (_e, command) => terminal.run(String(command), workFolder().path, path.join(app.getPath('userData'), 'terminal')));
ipcMain.handle('copy', (_e, text) => clipboard.writeText(String(text)));

app.setAboutPanelOptions({ applicationName: 'SSH HostCards', copyright: 'Просмотр и правка конфигов SSH' });

app.whenReady().then(() => {
  Menu.setApplicationMenu(buildMenu());
  createWindow();
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('window-all-closed', () => { if (!isMac) app.quit(); });
