'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hostcards', {
  platform: process.platform,
  start: () => ipcRenderer.invoke('start'),
  open: () => ipcRenderer.invoke('open'),
  reload: () => ipcRenderer.invoke('reload'),
  save: (file, before, form) => ipcRenderer.invoke('save', file, before, form),
  about: () => ipcRenderer.invoke('about'),
  settings: () => ipcRenderer.invoke('settings'),
  saveSettings: (changes) => ipcRenderer.invoke('save-settings', changes),
  folder: () => ipcRenderer.invoke('folder'),
  chooseFolder: () => ipcRenderer.invoke('choose-folder'),
  resetFolder: () => ipcRenderer.invoke('reset-folder'),
  run: (command) => ipcRenderer.invoke('run', command),
  copy: (text) => ipcRenderer.invoke('copy', text),
  onConfig: (fn) => ipcRenderer.on('config', (_e, result) => fn(result)),
  onCommand: (fn) => ipcRenderer.on('command', (_e, name) => fn(name)),
});
