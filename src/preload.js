const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('overlayApi', {
  getCareerState: () => ipcRenderer.invoke('career-get-state'),
  listCareerSaves: () => ipcRenderer.invoke('career-list-saves'),
  selectCareerSave: file => ipcRenderer.invoke('career-select-save', file),
  forceCareerSync: () => ipcRenderer.invoke('career-force-sync'),
  getSnapshot: () => ipcRenderer.invoke('get-snapshot'),
  listFiles: () => ipcRenderer.invoke('list-files'),
  loadFile: (filePath) => ipcRenderer.invoke('load-file', filePath),
  pickFile: () => ipcRenderer.invoke('pick-file'),
  pickFolder: () => ipcRenderer.invoke('pick-folder'),
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (partial) => ipcRenderer.invoke('save-config', partial),
  toggleOverlay: () => ipcRenderer.invoke('toggle-overlay'),
  hideOverlay: () => ipcRenderer.invoke('hide-overlay'),
  setClickThrough: (enabled) => ipcRenderer.invoke('set-click-through', enabled),
  quitApp: () => ipcRenderer.invoke('quit-app'),
  githubSyncData: () => ipcRenderer.invoke('github-sync-data'),
  githubDeployMobile: () => ipcRenderer.invoke('github-deploy-mobile'),
  githubPagesUrl: (repo) => ipcRenderer.invoke('github-pages-url', repo),
  copyText: (txt) => ipcRenderer.invoke('copy-text', txt),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  getAppVersion: () => ipcRenderer.invoke('app-version'),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  applyUpdate: () => ipcRenderer.invoke('apply-update'),
  onGithubSyncStatus: (cb) => {
    const handler = (_ev, data) => cb(data);
    ipcRenderer.on('github-sync-status', handler);
    return () => ipcRenderer.removeListener('github-sync-status', handler);
  },
  onSnapshot: (cb) => {
    const handler = (_ev, data) => cb(data);
    ipcRenderer.on('snapshot-updated', handler);
    return () => ipcRenderer.removeListener('snapshot-updated', handler);
  },
  onClickThroughChanged: (cb) => {
    const handler = (_ev, enabled) => cb(enabled);
    ipcRenderer.on('click-through-changed', handler);
    return () => ipcRenderer.removeListener('click-through-changed', handler);
  }
});
