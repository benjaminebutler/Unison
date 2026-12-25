import { contextBridge, ipcRenderer } from 'electron';
import type { ChatApi } from './chat-types';

function subscribe<T>(channel: string, listener: (value: T) => void) {
  const handler = (_event: Electron.IpcRendererEvent, value: T) =>
    listener(value);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}
const chats: ChatApi = {
  models: () => ipcRenderer.invoke('chat:models'),
  modelInfo: (name) => ipcRenderer.invoke('chat:model-info', name),
  warmModel: (name) => ipcRenderer.invoke('models:warm', name),
  deleteModel: (name) => ipcRenderer.invoke('models:delete', name),
  searchCatalog: (...args) => ipcRenderer.invoke('catalog:search', ...args),
  hardware: () => ipcRenderer.invoke('hardware'),
  status: () => ipcRenderer.invoke('status'),
  skills: () => ipcRenderer.invoke('skills:list'),
  saveSkill: (id, draft) => ipcRenderer.invoke('skills:save', id, draft),
  enableSkill: (id, enabled) =>
    ipcRenderer.invoke('skills:enable', id, enabled),
  deleteSkill: (id) => ipcRenderer.invoke('skills:delete', id),
  importSkill: () => ipcRenderer.invoke('skills:import'),
  openSkills: () => ipcRenderer.invoke('skills:open'),
  mcpServers: () => ipcRenderer.invoke('mcp:list'),
  addMcp: (config) => ipcRenderer.invoke('mcp:add', config),
  enableMcp: (name, enabled) => ipcRenderer.invoke('mcp:enable', name, enabled),
  allowMcpTool: (name, tool, allowed) =>
    ipcRenderer.invoke('mcp:allow', name, tool, allowed),
  retryMcp: (name) => ipcRenderer.invoke('mcp:retry', name),
  removeMcp: (name) => ipcRenderer.invoke('mcp:remove', name),
  onMcp: (listener) => subscribe('mcp:changed', listener),
  answerApproval: (id, answer) => ipcRenderer.invoke('mcp:answer', id, answer),
  downloadOptions: (source, id) =>
    ipcRenderer.invoke('catalog:options', source, id),
  download: (name) => ipcRenderer.invoke('downloads:start', name),
  cancelDownload: (name) => ipcRenderer.invoke('downloads:cancel', name),
  downloads: () => ipcRenderer.invoke('downloads:list'),
  onDownloads: (listener) => subscribe('downloads:changed', listener),
  openLink: (url) => ipcRenderer.invoke('open-link', url),
  listChats: () => ipcRenderer.invoke('chat:list'),
  messages: (id) => ipcRenderer.invoke('chat:messages', id),
  editChat: (id, edit) => ipcRenderer.invoke('chat:edit', id, edit),
  deleteChat: (id) => ipcRenderer.invoke('chat:delete', id),
  branchChat: (id, messageId) =>
    ipcRenderer.invoke('chat:branch', id, messageId),
  writeBrief: (id, model) => ipcRenderer.invoke('handoff:write', id, model),
  stopBrief: (id) => ipcRenderer.invoke('handoff:stop', id),
  onBrief: (listener) => subscribe('handoff:progress', listener),
  startHandoff: (...args) => ipcRenderer.invoke('handoff:start', ...args),
  openFile: (path) => ipcRenderer.invoke('files:open', path),
  showFile: (path) => ipcRenderer.invoke('files:show', path),
  saveText: (...args) => ipcRenderer.invoke('save:text', ...args),
  savePicture: (name, source) =>
    ipcRenderer.invoke('save:picture', name, source),
  answerQuiz: (id, answers) => ipcRenderer.invoke('quiz:answer', id, answers),
  generate: (request) => ipcRenderer.invoke('chat:generate', request),
  stop: (id) => ipcRenderer.invoke('chat:stop', id),
  onTitle: (listener) => subscribe('chat:title', listener),
  onStream: (listener) => subscribe('chat:stream', listener),
};
contextBridge.exposeInMainWorld('unisonChat', chats);
contextBridge.exposeInMainWorld('unisonAppearance', {
  setLight: (light: boolean) => ipcRenderer.send('unison-theme', light),
});
window.addEventListener('load', () =>
  requestAnimationFrame(() =>
    requestAnimationFrame(() => ipcRenderer.send('unison-ready')),
  ),
);
