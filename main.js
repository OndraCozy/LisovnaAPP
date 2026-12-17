'use strict';
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

app.commandLine.appendSwitch('lang', 'cs');

const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');

function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); } catch { return {}; }
}
function writeSettings(s) {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 2));
}

async function callApi(payload) {
  const s = readSettings();
  if (!s.url) throw new Error('Není nastavena adresa (URL) Apps Scriptu.');
  let res;
  try {
    res = await fetch(s.url.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, token: s.token || '' }),
      redirect: 'follow',
      signal: AbortSignal.timeout(30000),
    });
  } catch (e) {
    throw new Error(e.name === 'TimeoutError' ? 'Vypršel časový limit spojení.' : 'Bez připojení k internetu nebo k Google.');
  }
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch {
    throw new Error('Neplatná odpověď (HTTP ' + res.status + '). Zkontroluj URL a že je skript nasazený pro „Kdokoli“.');
  }
  if (!data.ok) throw new Error(data.error || 'Chyba serveru');
  return data;
}

function createWindow() {
  const s = readSettings();
  const b = s.bounds || {};
  const win = new BrowserWindow({
    width: b.width || 1440,
    height: b.height || 900,
    x: b.x, y: b.y,
    minWidth: 980,
    minHeight: 620,
    title: 'Lisovna',
    backgroundColor: '#0f1115',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.on('close', () => {
    const cur = readSettings();
    cur.bounds = win.getBounds();
    writeSettings(cur);
  });
}

ipcMain.handle('settings:get', () => {
  const s = readSettings();
  delete s.bounds;
  return s;
});
ipcMain.handle('settings:set', (_e, patch) => {
  const s = { ...readSettings(), ...patch };
  writeSettings(s);
  return true;
});
ipcMain.handle('api', async (_e, payload) => {
  try { return { ok: true, data: await callApi(payload) }; }
  catch (err) { return { ok: false, error: err.message }; }
});
ipcMain.handle('platform', () => process.platform);

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
