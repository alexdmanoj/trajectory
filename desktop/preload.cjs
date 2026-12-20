/**
 * The few things the app's page may ask the desktop program: its version, and whether a newer one is out and ready.
 * Nothing else of the computer is reachable from the page.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('trajectoryApp', {
  info: () => ipcRenderer.invoke('app-info'),
  updateState: () => ipcRenderer.invoke('update-state'),
  checkForUpdates: () => ipcRenderer.invoke('update-check'),
  installUpdate: () => ipcRenderer.invoke('update-install'),
  onUpdate: (fn) => {
    const listener = (_e, state) => fn(state);
    ipcRenderer.on('update-state', listener);
    return () => ipcRenderer.removeListener('update-state', listener);
  },
});
