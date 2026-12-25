import type { Download } from './chat-types';
import {
  ensureServer,
  forgetModels,
  installedModels,
  prepareModel,
  readLines,
  request,
} from './ollama';

type Progress = {
  status?: string;
  digest?: string;
  completed?: number;
  total?: number;
  error?: string;
};

export class Downloads {
  private items = new Map<string, Download>();
  private active = new Map<string, AbortController>();
  private timer: NodeJS.Timeout | undefined;
  constructor(private changed: (downloads: Download[]) => void) {}

  list() {
    return [...this.items.values()];
  }
  private notify(now = false) {
    if (now) {
      clearTimeout(this.timer);
      this.timer = undefined;
      this.changed(this.list());
    } else
      this.timer ??= setTimeout(() => {
        this.timer = undefined;
        this.changed(this.list());
      }, 250);
  }
  start(name: string) {
    if (!/^[\w.-]+(\/[\w.-]+){0,2}(:[\w.-]+)?$/.test(name))
      throw new Error('That is not a valid model name.');
    if (this.active.has(name)) return;
    const controller = new AbortController();
    const item: Download = {
      name,
      state: 'active',
      status: 'Starting…',
      completed: 0,
      total: 0,
    };
    this.active.set(name, controller);
    this.items.set(name, item);
    this.notify(true);
    void this.pull(item, controller.signal);
  }
  private async pull(item: Download, signal: AbortSignal) {
    const layers = new Map<string, { completed: number; total: number }>();
    let success = false;
    try {
      await ensureServer();
      const response = await request('/api/pull', { model: item.name }, signal);
      await readLines<Progress>(response, (update) => {
        if (update.digest && update.total) {
          layers.set(update.digest, {
            completed: update.completed ?? 0,
            total: update.total,
          });
          item.completed = item.total = 0;
          for (const layer of layers.values()) {
            item.completed += layer.completed;
            item.total += layer.total;
          }
          item.status = 'Downloading';
        } else if (/verifying/.test(update.status ?? ''))
          item.status = 'Verifying…';
        if (update.status === 'success') success = true;
        this.notify();
      });
      if (!success) throw new Error('The download ended early.');
      item.status = 'Getting it ready…';
      this.notify();
      await prepareModel(item.name);
      item.state = 'done';
      item.status = 'Installed';
    } catch (error) {
      if (signal.aborted) this.items.delete(item.name);
      else {
        item.state = 'error';
        item.status =
          error instanceof Error ? error.message : 'The download failed.';
      }
    } finally {
      this.active.delete(item.name);
      forgetModels();
      this.notify(true);
    }
  }
  /** Stop a download, or dismiss one that failed. Ollama keeps partial files. */
  cancel(name: string) {
    const controller = this.active.get(name);
    if (controller) controller.abort();
    else if (this.items.delete(name)) this.notify(true);
  }
  stopAll() {
    for (const controller of this.active.values()) controller.abort();
  }
  async remove(name: string) {
    if (!(await installedModels()).some((model) => model.name === name))
      throw new Error('That model is no longer installed.');
    await request('/api/delete', { model: name }, undefined, 'DELETE');
    this.items.delete(name);
    forgetModels();
    this.notify(true);
  }
}
