import { contextBridge, ipcRenderer } from 'electron';
contextBridge.exposeInMainWorld('unisonAppearance', {
  setLight: (light: boolean) => ipcRenderer.send('unison-theme', light),
});
window.addEventListener('load', () =>
  requestAnimationFrame(() =>
    requestAnimationFrame(() => ipcRenderer.send('unison-ready')),
  ),
);
