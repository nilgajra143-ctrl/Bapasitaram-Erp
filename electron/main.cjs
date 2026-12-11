'use strict';

const path = require('node:path');
const { app, BrowserWindow, dialog, shell } = require('electron');
const { startLocalDistServer } = require('./static-server.cjs');
const { classifyWindowUrl, sanitizeUserAgentForGoogleAuth } = require('./url-policy.cjs');

let mainWindow = null;
let localServerHandle = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getDistDirectory() {
  return path.resolve(__dirname, '..', 'dist');
}

async function createMainWindow() {
  const distDir = getDistDirectory();
  localServerHandle = await startLocalDistServer(distDir, 0);

  const cleanUa = sanitizeUserAgentForGoogleAuth(app.userAgentFallback);
  if (cleanUa) {
    app.userAgentFallback = cleanUa;
  }

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'BAPASITARAM ENTERPRISE — Transport Management ERP',
    backgroundColor: '#0b111c',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow) {
      mainWindow.maximize();
      mainWindow.show();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const decision = classifyWindowUrl(url);
    if (decision === 'auth_popup') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          backgroundColor: '#0b111c',
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }

    if (decision === 'external') {
      void shell.openExternal(url);
    }

    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (localServerHandle && targetUrl.startsWith(localServerHandle.url)) {
      return;
    }
    const decision = classifyWindowUrl(targetUrl);
    if (decision === 'external') {
      event.preventDefault();
      void shell.openExternal(targetUrl);
      return;
    }
    event.preventDefault();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(localServerHandle.url);
}

app.whenReady().then(async () => {
  try {
    await createMainWindow();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    dialog.showErrorBox(
      'BAPASITARAM ERP Startup Error',
      `Unable to launch the desktop ERP bundle.\n\n${message}`
    );
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (localServerHandle && localServerHandle.server) {
    try {
      localServerHandle.server.close();
    } catch {
      // Ignore shutdown close error
    }
    localServerHandle = null;
  }
});
