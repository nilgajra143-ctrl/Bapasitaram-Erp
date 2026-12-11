'use strict';

const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('bapasitaramDesktop', Object.freeze({
  isElectron: true,
  platform: process.platform,
}));
