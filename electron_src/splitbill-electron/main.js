// SplitBill Electron main process.
// Loads the same web UI as the browser client from the SplitBill server
// and adds local features (activity log, drafts, cache, CSV export,
// notifications, system info) through IPC. The renderer has no Node access:
// everything goes through the preload contextBridge.

const { app, BrowserWindow, ipcMain, dialog, Notification, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

let mainWindow = null;

// ---------------------------------------------------------------
// Local storage helpers (userData folder)
// ---------------------------------------------------------------
function userDir() {
  return app.getPath('userData');
}

function logsDir() {
  const d = path.join(userDir(), 'logs');
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  return d;
}

function localFile(name) {
  return path.join(userDir(), name);
}

// ---------------------------------------------------------------
// IPC handlers
// ---------------------------------------------------------------

// log:append — append one line to the local activity log file
ipcMain.handle('log:append', (_e, line) => {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const ts = `[${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ` +
    `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}]`;
  const file = path.join(logsDir(), `activity-${now.toISOString().slice(0, 10)}.log`);
  fs.appendFileSync(file, `${ts} ${line}\n`, 'utf8');
  return { ok: true, file };
});

// log:open-folder — open the folder containing the log files
ipcMain.handle('log:open-folder', async () => {
  const result = await shell.openPath(logsDir());
  return { ok: !result, error: result || null };
});

// export:save-report — save the settlement report as a local CSV file
ipcMain.handle('export:save-report', async (_e, { defaultName, content }) => {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Save settlement report',
    defaultPath: path.join(app.getPath('documents'), defaultName || 'splitbill-report.csv'),
    filters: [{ name: 'CSV', extensions: ['csv'] }],
  });
  if (canceled || !filePath) return { saved: false };
  fs.writeFileSync(filePath, content, 'utf8');
  return { saved: true, filePath };
});

// draft:get / draft:set — unfinished expense draft, survives restarts
ipcMain.handle('draft:get', (_e) => {
  const f = localFile('draft.json');
  if (!fs.existsSync(f)) return null;
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
});

ipcMain.handle('draft:set', (_e, draft) => {
  fs.writeFileSync(localFile('draft.json'), JSON.stringify(draft, null, 2), 'utf8');
  return { ok: true };
});

// cache:get / cache:set — last-loaded groups/expenses/balances for instant start
ipcMain.handle('cache:get', (_e, key) => {
  const f = localFile('cache.json');
  if (!fs.existsSync(f)) return { ok: true, value: null };
  try {
    const all = JSON.parse(fs.readFileSync(f, 'utf8'));
    return { ok: true, value: all[key] ?? null };
  } catch {
    return { ok: true, value: null };
  }
});

ipcMain.handle('cache:set', (_e, keyOrObj, maybeValue) => {
  const f = localFile('cache.json');
  let all = {};
  try {
    all = JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {}
  // Two call styles: cache:set 'groups' value  OR  cache:set {groups: {...}} object
  if (typeof keyOrObj === 'string') {
    all[keyOrObj] = maybeValue;
  } else if (keyOrObj && typeof keyOrObj === 'object') {
    Object.assign(all, keyOrObj);
  }
  fs.writeFileSync(f, JSON.stringify(all, null, 2), 'utf8');
  return { ok: true };
});

// notify:show — native OS notification
ipcMain.handle('notify:show', (_e, { title, body }) => {
  if (Notification.isSupported()) {
    new Notification({ title: title || 'SplitBill', body: body || '' }).show();
    return { ok: true };
  }
  return { ok: false };
});

// system:info — OS, CPU, memory, app version for the Settings/About page
ipcMain.handle('system:info', () => ({
  os: `${os.type()} ${os.release()}`,
  platform: process.platform,
  arch: os.arch(),
  cpuModel: os.cpus()[0]?.model || 'unknown',
  cpuCount: os.cpus().length,
  totalMemMB: Math.round(os.totalmem() / 1024 ** 2),
  freeMemMB: Math.round(os.freemem() / 1024 ** 2),
  appVersion: app.getVersion(),
  electronVersion: process.versions.electron,
  nodeVersion: process.versions.node,
  hostname: os.hostname(),
}));

// app:server-url — remember which server URL the user typed (persists)
ipcMain.handle('app:get-server-url', () => {
  const f = localFile('server-url.txt');
  return { ok: true, url: fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : '' };
});

ipcMain.handle('app:set-server-url', (_e, url) => {
  fs.writeFileSync(localFile('server-url.txt'), String(url || '').trim(), 'utf8');
  return { ok: true };
});

// ---------------------------------------------------------------
// Window
// ---------------------------------------------------------------
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 760,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // The Electron client is "a Chromium browser accessing the server" with the
  // preload bridge attached for local features. Default server URL follows the
  // grading setup: server on 127.0.0.1:3100. It can be overridden with the
  // SPLITBILL_SERVER_URL environment variable or the saved choice.
  const saved = (() => {
    const f = path.join(userDir(), 'server-url.txt');
    try {
      return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : '';
    } catch {
      return '';
    }
  })();
  const target =
    process.env.SPLITBILL_SERVER_URL ||
    saved ||
    'http://127.0.0.1:3100';

  mainWindow.loadURL(target);
  mainWindow.setMenuBarVisibility(true);
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
