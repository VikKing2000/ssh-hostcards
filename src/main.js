'use strict';
const { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, nativeTheme, shell } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { decode } = require('./decode.js');
const i18n = require('./i18n.js');
const terminal = require('./terminal.js');
const { saveConnection } = require('./save.js');

const { t, has } = i18n;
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

// Язык и тема. lang: язык, который действует сейчас, language: что выбрано в настройках.
const THEMES = ['system', 'light', 'dark'];
function settings() {
  const { language = 'system', theme = 'system' } = loadState();
  const lang = i18n.LANGUAGES.includes(language) ? language : i18n.detect(app.getPreferredSystemLanguages());
  return { language, theme, lang };
}
function applySettings() {
  const { theme, lang } = settings();
  i18n.setLanguage(lang);
  nativeTheme.themeSource = THEMES.includes(theme) ? theme : 'system';
  Menu.setApplicationMenu(buildMenu());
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
    title: t('folder.title'),
    message: t('dialog.folderMessage'),
    buttonLabel: t('dialog.select'),
    defaultPath: workFolder().path,
    properties: ['openDirectory', 'createDirectory', 'showHiddenFiles'],
  });
  if (!canceled && filePaths[0]) saveState({ workFolder: filePaths[0] });
  return workFolder();
}

function readConfig(file) {
  const base = { path: file, isDefault: path.resolve(file) === DEFAULT_CONFIG, home: os.homedir() };
  try {
    if (fs.statSync(file).size > MAX_SIZE) {
      return { ...base, error: t('read.big') };
    }
    const text = decode(fs.readFileSync(file));
    if (text === null) return { ...base, error: t('read.binary') };
    if (/^-----BEGIN [A-Z ]*PRIVATE KEY-----/m.test(text)) {
      return { ...base, error: t('read.key') };
    }
    return { ...base, text };
  } catch (e) {
    return { ...base, error: has(`read.${e.code}`) ? t(`read.${e.code}`) : t('read.failed', { reason: e.message }) };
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
    title: t('dialog.openTitle'),
    message: t('dialog.openMessage'),
    buttonLabel: t('dialog.open'),
    defaultPath: start,
    properties: ['openFile', 'showHiddenFiles'],
    filters: [{ name: t('dialog.allFiles'), extensions: ['*'] }],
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
  // На macOS программа живёт и без окна: тогда сначала открываем его.
  const command = (name) => () => {
    if (win) { win.webContents.send('command', name); return; }
    createWindow();
    win.webContents.once('did-finish-load', () => win.webContents.send('command', name));
  };
  const about = { label: t('menu.about'), click: command('about') };
  const settings = { label: t('menu.settings'), accelerator: 'CmdOrCtrl+,', click: command('settings') };
  return Menu.buildFromTemplate([
    ...(isMac ? [{
      label: 'HostCards',
      submenu: [
        about, { type: 'separator' },
        settings, { type: 'separator' },
        { role: 'hide', label: t('menu.hide') }, { role: 'hideOthers', label: t('menu.hideOthers') },
        { type: 'separator' }, { role: 'quit', label: t('menu.quitMac') },
      ],
    }] : []),
    {
      label: t('menu.file'),
      submenu: [
        { label: t('bar.open'), accelerator: 'CmdOrCtrl+O', click: openDialog },
        { label: t('menu.new'), accelerator: 'CmdOrCtrl+N', click: command('new') },
        { label: t('menu.reload'), accelerator: 'CmdOrCtrl+R', click: reload },
        { label: isMac ? t('menu.finder') : t('menu.explorer'), click: () => currentPath && shell.showItemInFolder(currentPath) },
        { type: 'separator' },
        ...(isMac ? [] : [settings, { type: 'separator' }]),
        isMac ? { role: 'close', label: t('menu.close') } : { role: 'quit', label: t('menu.quit') },
      ],
    },
    {
      label: t('menu.edit'),
      submenu: [
        { role: 'cut', label: t('menu.cut') }, { role: 'copy', label: t('menu.copy') },
        { role: 'paste', label: t('menu.paste') }, { role: 'selectAll', label: t('menu.selectAll') },
        { type: 'separator' },
        { label: t('list.search'), accelerator: 'CmdOrCtrl+F', click: command('search') },
      ],
    },
    {
      label: t('menu.view'),
      submenu: [
        { label: t('menu.expand'), click: command('expand') },
        { label: t('menu.collapse'), click: command('collapse') },
        { type: 'separator' },
        { role: 'zoomIn', label: t('menu.zoomIn') }, { role: 'zoomOut', label: t('menu.zoomOut') },
        { role: 'resetZoom', label: t('menu.zoomReset') },
      ],
    },
    ...(isMac ? [] : [{ label: t('menu.help'), submenu: [about] }]),
  ]);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1120, height: 760, minWidth: 760, minHeight: 480, title: 'HostCards', show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#161b1a' : '#eef1f0',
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
  if (file !== currentPath) return { error: t('save.otherFile'), field: '' };
  const answer = saveConnection(currentPath, before, form, path.join(app.getPath('userData'), 'backups'));
  return answer.error ? answer : { ...answer, config: openFile(currentPath) };
});
ipcMain.handle('about', () => ({
  version: app.getVersion(),
  license: fs.readFileSync(path.join(__dirname, '..', 'LICENSE'), 'utf8'),
}));
ipcMain.handle('settings', settings);
ipcMain.handle('save-settings', (_e, changes) => {
  const { language, theme } = { ...settings(), ...changes };
  if (language !== 'system' && !i18n.LANGUAGES.includes(language)) return settings();
  if (!THEMES.includes(theme)) return settings();
  saveState({ language, theme });
  applySettings();
  return settings();
});
ipcMain.handle('folder', workFolder);
ipcMain.handle('choose-folder', chooseFolder);
ipcMain.handle('reset-folder', () => { saveState({ workFolder: '' }); return workFolder(); });
ipcMain.handle('run', (_e, command) => terminal.run(String(command), workFolder().path, path.join(app.getPath('userData'), 'terminal')));
ipcMain.handle('copy', (_e, text) => clipboard.writeText(String(text)));

// До версии 0.6.0 интерфейс был только русским: тем, кто им уже пользовался, язык сам не меняем.
if (loadState().lastPath && !loadState().language) saveState({ language: 'ru' });

app.whenReady().then(() => {
  applySettings();
  createWindow();
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('window-all-closed', () => { if (!isMac) app.quit(); });
