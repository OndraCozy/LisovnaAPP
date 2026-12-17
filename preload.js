'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lisovna', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  call: (payload) => ipcRenderer.invoke('api', payload),
  platform: () => ipcRenderer.invoke('platform'),
});
