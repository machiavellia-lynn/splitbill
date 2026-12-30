// SplitBill Electron preload bridge.
// Exposes exactly the IPC channels from the spec to the renderer through
// contextBridge. The renderer never touches Node.js directly.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('splitbill', {
  // logging
  logAppend: (line) => ipcRenderer.invoke('log:append', line),
  logOpenFolder: () => ipcRenderer.invoke('log:open-folder'),

  // export
  exportSaveReport: (defaultName, csv) =>
    ipcRenderer.invoke('export:save-report', { defaultName, csv }),

  // drafts & cache
  draftGet: () => ipcRenderer.invoke('draft:get'),
  draftSet: (draft) => ipcRenderer.invoke('draft:set', draft),
  cacheGet: (key) => ipcRenderer.invoke('cache:get', key),
  cacheSet: (key, value) => ipcRenderer.invoke('cache:set', key, value),

  // notifications & system info
  notifyShow: (title, body) => ipcRenderer.invoke('notify:show', { title, body }),
  systemInfo: () => ipcRenderer.invoke('system:info'),

  // server url persistence
  getServerUrl: () => ipcRenderer.invoke('app:get-server-url'),
  setServerUrl: (url) => ipcRenderer.invoke('app:set-server-url', url),
});
