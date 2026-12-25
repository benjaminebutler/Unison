import { app, dialog, ipcMain, shell, webContents } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ChatStore } from './chat-store';
import { downloadOptions, searchCatalog } from './catalog';
import { Downloads } from './downloads';
import { cleanName, Files, renderFile, saveKinds } from './files';
import { getHardware } from './hardware';
import { Mcp } from './mcp';
import {
  getModelInfo,
  getStatus,
  installedModels,
  releaseModels,
  warmModel,
} from './ollama';
import { Skills } from './skills';
import { Titles } from './titles';
import { runTurn, writeBrief } from './turn';
import type {
  ApprovalAnswer,
  ChatApi,
  ChatMessage,
  TurnRequest,
} from './chat-types';

function broadcast(channel: string, value: unknown) {
  for (const contents of webContents.getAllWebContents())
    if (!contents.isDestroyed()) contents.send(channel, value);
}
/** Answer a renderer call, typed by the method it serves. */
function handle<K extends keyof ChatApi>(
  channel: string,
  _method: K,
  action: (
    ...args: Parameters<ChatApi[K]>
  ) => ReturnType<ChatApi[K]> | Awaited<ReturnType<ChatApi[K]>>,
) {
  ipcMain.handle(channel, (_event, ...args) =>
    action(...(args as Parameters<ChatApi[K]>)),
  );
}

export function registerChatHandlers() {
  const data = app.getPath('userData');
  const store = new ChatStore(path.join(data, 'chats.sqlite'));
  const skills = new Skills(path.join(data, 'skills'));
  const mcp = new Mcp(path.join(data, 'mcp.json'), (servers) =>
    broadcast('mcp:changed', servers),
  );
  // A portable copy, or one with its own data folder, keeps files there too.
  const usual = data === path.join(app.getPath('appData'), app.getName());
  const files = new Files(
    usual
      ? path.join(app.getPath('documents'), 'Unison')
      : path.join(data, 'files'),
  );
  const downloads = new Downloads((list) =>
    broadcast('downloads:changed', list),
  );
  const titles = new Titles(store, (id, title) =>
    broadcast('chat:title', { id, title }),
  );
  const active = new Map<string, AbortController>();
  /** Replies being written; they are saved as a whole at the end. */
  const replies = new Map<string, ChatMessage>();
  const approvals = new Map<string, (answer: ApprovalAnswer) => void>();

  handle('chat:models', 'models', () => installedModels());
  handle('chat:model-info', 'modelInfo', (name) => getModelInfo(name));
  // Loading early is only a head start; a real failure appears on send.
  handle('models:warm', 'warmModel', (name) => warmModel(name).catch(() => {}));
  handle('models:delete', 'deleteModel', (name) => downloads.remove(name));
  handle('catalog:search', 'searchCatalog', (...args) =>
    searchCatalog(...args),
  );
  handle('catalog:options', 'downloadOptions', (source, id) =>
    downloadOptions(source, id),
  );
  handle('downloads:list', 'downloads', () => downloads.list());
  handle('downloads:start', 'download', (name) => downloads.start(name));
  handle('downloads:cancel', 'cancelDownload', (name) =>
    downloads.cancel(name),
  );
  handle('hardware', 'hardware', () => getHardware());
  handle('status', 'status', () => getStatus());
  handle('open-link', 'openLink', async (url) => {
    if (/^https?:$/.test(new URL(url).protocol)) await shell.openExternal(url);
  });

  handle('skills:list', 'skills', () => skills.list());
  handle('skills:save', 'saveSkill', (id, draft) => skills.save(id, draft));
  handle('skills:enable', 'enableSkill', (id, enabled) =>
    skills.setEnabled(id, enabled),
  );
  // The recycle bin keeps a deleted skill recoverable.
  handle('skills:delete', 'deleteSkill', (id) =>
    shell.trashItem(skills.folderOf(id)),
  );
  handle('skills:import', 'importSkill', async () => {
    const { filePaths } = await dialog.showOpenDialog({
      title: 'Import a skill',
      properties: ['openFile'],
      filters: [{ name: 'Skill', extensions: ['md'] }],
    });
    if (!filePaths[0]) return false;
    skills.import(await fs.readFile(filePaths[0], 'utf8'));
    return true;
  });
  handle('skills:open', 'openSkills', async () => {
    await shell.openPath(skills.folder);
  });

  handle('mcp:list', 'mcpServers', () => mcp.list());
  handle('mcp:add', 'addMcp', (config) => mcp.add(config));
  handle('mcp:enable', 'enableMcp', (name, enabled) =>
    mcp.setEnabled(name, enabled),
  );
  handle('mcp:allow', 'allowMcpTool', (name, tool, allowed) =>
    mcp.setAllowed(name, tool, allowed),
  );
  handle('mcp:retry', 'retryMcp', (name) => mcp.retry(name));
  handle('mcp:remove', 'removeMcp', (name) => mcp.remove(name));
  handle('mcp:answer', 'answerApproval', (id, answer) =>
    approvals.get(id)?.(answer),
  );

  handle('chat:list', 'listChats', () => store.list());
  handle('chat:messages', 'messages', (id) => store.messages(id));
  handle('chat:edit', 'editChat', (id, edit) => store.edit(id, edit));
  handle('chat:delete', 'deleteChat', (id) => {
    active.get(id)?.abort();
    store.delete(id);
  });
  handle('chat:branch', 'branchChat', (id, messageId) =>
    store.branch(id, messageId),
  );
  const briefs = new Map<string, AbortController>();
  handle('handoff:write', 'writeBrief', async (id, model) => {
    if (active.has(id))
      throw new Error('Wait for the reply to finish before handing off.');
    briefs.get(id)?.abort();
    const controller = new AbortController();
    briefs.set(id, controller);
    titles.pause();
    try {
      return await writeBrief(
        store,
        id,
        model,
        await getModelInfo(model),
        controller.signal,
        (text) => broadcast('handoff:progress', { id, text }),
      );
    } finally {
      if (briefs.get(id) === controller) briefs.delete(id);
    }
  });
  handle('handoff:stop', 'stopBrief', (id) => briefs.get(id)?.abort());
  handle('handoff:start', 'startHandoff', (id, brief, model, thinking) => {
    if (!brief.trim()) throw new Error('The brief is empty.');
    return store.handOff(id, brief.trim().slice(0, 12_000), model, thinking);
  });
  handle('files:open', 'openFile', (file) => files.open(file));
  handle('files:show', 'showFile', (file) => files.show(file));
  const save = async (
    name: string,
    filters: Electron.FileFilter[],
    write: (file: string) => Promise<string | Buffer> | string | Buffer,
  ) => {
    const [extension] = filters[0].extensions;
    const { filePath } = await dialog.showSaveDialog({
      defaultPath:
        // Titles may hold characters that file names can't.
        (name
          .replace(/[<>:"/\\|?*\p{Cc}]+/gu, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80) || 'Unison') +
        '.' +
        extension,
      filters,
    });
    if (!filePath) return false;
    await fs.writeFile(filePath, await write(filePath));
    return true;
  };
  handle('save:text', 'saveText', (name, text, kind) => {
    if (!kind) return save(name, saveKinds, (file) => renderFile(file, text));
    // Code is saved exactly as shown.
    const extension = path.extname(cleanName('code.' + kind)).slice(1);
    return save(
      name,
      [
        { name: extension.toUpperCase() + ' file', extensions: [extension] },
        { name: 'All files', extensions: ['*'] },
      ],
      () => text,
    );
  });
  handle('save:picture', 'savePicture', (name, source) => {
    const match = /^data:image\/(jpeg|png|gif|webp);base64,(.+)$/.exec(source);
    if (!match) throw new Error('That picture can’t be saved.');
    const extension = match[1] === 'jpeg' ? 'jpg' : match[1];
    return save(name, [{ name: 'Picture', extensions: [extension] }], () =>
      Buffer.from(match[2], 'base64'),
    );
  });
  handle('quiz:answer', 'answerQuiz', (id, answers) => {
    const quiz = replies.get(id)?.quiz;
    if (quiz) quiz.answers = answers;
    else store.answerQuiz(id, answers);
  });
  handle('chat:stop', 'stop', (id) => {
    active.get(id)?.abort();
  });
  ipcMain.handle('chat:generate', async (event, request: TurnRequest) => {
    if (active.has(request.chatId))
      throw new Error('This chat already has a response in progress.');
    if ((!request.content.trim() && !request.images.length) || !request.model)
      throw new Error('Enter a message and choose an installed model.');
    const controller = new AbortController();
    const { signal } = controller;
    active.set(request.chatId, controller);
    titles.pause();
    let message: ChatMessage | undefined;
    try {
      const info = await getModelInfo(request.model);
      if (!info.thinking.some((option) => option.label === request.thinking))
        throw new Error(
          'The selected thinking level is unavailable for this model.',
        );
      if (signal.aborted) throw new Error('Request stopped.');
      message = store.begin(request);
      replies.set(message.id, message);
      await runTurn(
        {
          store,
          mcp,
          skills,
          files,
          ask: (approval, abort) =>
            new Promise<ApprovalAnswer>((resolve) => {
              approvals.set(approval.id, resolve);
              abort.addEventListener('abort', () => resolve('deny'), {
                once: true,
              });
            }).finally(() => approvals.delete(approval.id)),
          send: (update) => {
            if (!event.sender.isDestroyed())
              event.sender.send('chat:stream', update);
          },
        },
        request,
        message,
        info,
        signal,
      );
      message.status = 'complete';
    } catch (error) {
      if (!message) throw error;
      message.status = signal.aborted ? 'stopped' : 'error';
      message.error = signal.aborted
        ? ''
        : error instanceof Error
          ? error.message
          : 'Ollama request failed.';
    } finally {
      active.delete(request.chatId);
      if (message) replies.delete(message.id);
    }
    if (request.replaces) {
      // Keep the earlier answer unless there is something to replace it with.
      if (message.status !== 'complete' && !message.content.trim()) {
        store.deleteMessage(message.id);
        throw new Error(
          message.error || 'Stopped. Your earlier reply is kept.',
        );
      }
      store.deleteMessage(request.replaces);
    }
    store.update(message);
    // The chat's model may have been swapped during the reply; use the new one.
    const next = store.list().find((chat) => chat.id === request.chatId)?.model;
    if (!active.size && next) void titles.run(next);
    return message;
  });

  let released = false;
  app.on('before-quit', (event) => {
    if (released) return;
    released = true;
    event.preventDefault();
    for (const controller of [...active.values(), ...briefs.values()])
      controller.abort();
    titles.pause();
    downloads.stopAll();
    void Promise.race([
      Promise.allSettled([releaseModels(), mcp.close()]),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]).finally(() => app.quit());
  });
}
