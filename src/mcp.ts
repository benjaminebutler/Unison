import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { joinCommand, splitCommand } from './text';
import type { McpConfig, McpServer } from './chat-types';

type Saved = {
  command?: string;
  args?: string[];
  url?: string;
  enabled: boolean;
  /** Tools that may run without asking. */
  allowed: string[];
  /** Encrypted environment variables or request headers. */
  secret?: string;
};
type Tool = {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
};
type Live = {
  state: McpServer['state'];
  error: string;
  tools: Tool[];
  client?: Client;
};

function seal(values: Record<string, string>) {
  if (!Object.keys(values).length) return undefined;
  if (!safeStorage.isEncryptionAvailable())
    throw new Error(
      'This system has no secure storage, so keys can’t be saved safely.',
    );
  return safeStorage.encryptString(JSON.stringify(values)).toString('base64');
}
function unseal(secret?: string): Record<string, string> {
  return secret
    ? JSON.parse(safeStorage.decryptString(Buffer.from(secret, 'base64')))
    : {};
}

export class Mcp {
  private saved: Record<string, Saved> = {};
  private live = new Map<string, Live>();
  private jobs = new Map<string, Promise<void>>();
  constructor(
    private file: string,
    private changed: (servers: McpServer[]) => void,
  ) {
    if (fs.existsSync(file))
      try {
        this.saved = JSON.parse(fs.readFileSync(file, 'utf8')).servers ?? {};
      } catch {
        // Keep a damaged file for repair instead of failing to start.
        fs.renameSync(file, file + '.damaged');
      }
    for (const [name, server] of Object.entries(this.saved))
      if (server.enabled) this.connect(name);
  }
  private write() {
    const partial = this.file + '.tmp';
    fs.writeFileSync(partial, JSON.stringify({ servers: this.saved }, null, 2));
    fs.renameSync(partial, this.file);
  }
  private get(name: string) {
    if (!Object.hasOwn(this.saved, name))
      throw new Error('That server was removed.');
    return this.saved[name];
  }
  list(): McpServer[] {
    return Object.entries(this.saved).map(([name, server]) => {
      const live = this.live.get(name);
      return {
        name,
        target: server.url ?? joinCommand([server.command!, ...server.args!]),
        enabled: server.enabled,
        state: live?.state ?? 'off',
        error: live?.error ?? '',
        tools: (live?.tools ?? []).map((tool) => ({
          name: tool.name,
          description: tool.description ?? '',
          allowed: server.allowed.includes(tool.name),
        })),
      };
    });
  }
  private notify() {
    this.changed(this.list());
  }
  add(config: McpConfig) {
    const name = config.name.replace(/\s+/g, ' ').trim();
    if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u.test(name))
      throw new Error('Give the server a short name using letters or numbers.');
    if (Object.hasOwn(this.saved, name))
      throw new Error('You already have a server named ' + name + '.');
    const target = config.target.trim();
    if (/<[^>]+>/.test(target))
      throw new Error('Fill in the parts shown in <angle brackets> first.');
    const entry: Saved = { enabled: true, allowed: [] };
    if (/^https?:\/\//i.test(target)) {
      const url = new URL(target);
      const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
      if (url.protocol !== 'https:' && !local)
        throw new Error('Online servers must use an https:// address.');
      entry.url = url.href;
    } else {
      const [command, ...args] = splitCommand(target);
      if (!command) throw new Error('Enter a command or web address.');
      entry.command = command;
      entry.args = args;
    }
    entry.secret = seal(config.variables);
    this.saved[name] = entry;
    this.write();
    this.connect(name);
  }
  setEnabled(name: string, enabled: boolean) {
    this.get(name).enabled = enabled;
    this.write();
    if (enabled) this.connect(name);
    else void this.disconnect(name);
  }
  setAllowed(name: string, tool: string, allowed: boolean) {
    const server = this.get(name);
    server.allowed = server.allowed.filter((other) => other !== tool);
    if (allowed) server.allowed.push(tool);
    this.write();
    this.notify();
  }
  isAllowed(name: string, tool: string) {
    return this.saved[name]?.allowed.includes(tool) ?? false;
  }
  remove(name: string) {
    this.get(name);
    delete this.saved[name];
    this.write();
    void this.disconnect(name);
  }
  retry(name: string) {
    this.get(name);
    this.connect(name);
  }
  private async disconnect(name: string) {
    const live = this.live.get(name);
    this.live.delete(name);
    this.notify();
    await live?.client?.close().catch(() => {});
  }
  private connect(name: string) {
    const previous = this.live.get(name);
    void previous?.client?.close().catch(() => {});
    const live: Live = { state: 'connecting', error: '', tools: [] };
    this.live.set(name, live);
    this.notify();
    // Ignore results from a connection that has since been replaced.
    const current = () => this.live.get(name) === live;
    const job = this.open(this.get(name), live, current)
      .catch((error) => {
        live.state = 'error';
        live.error = error instanceof Error ? error.message : String(error);
        void live.client?.close().catch(() => {});
      })
      .finally(() => {
        if (this.jobs.get(name) === job) this.jobs.delete(name);
        if (current()) this.notify();
      });
    this.jobs.set(name, job);
  }
  private async open(server: Saved, live: Live, current: () => boolean) {
    const variables = unseal(server.secret);
    const client = new Client({ name: 'Unison', version: app.getVersion() });
    live.client = client;
    let output = '';
    let transport: StdioClientTransport | StreamableHTTPClientTransport;
    if (server.url)
      transport = new StreamableHTTPClientTransport(new URL(server.url), {
        requestInit: { headers: variables },
      });
    else {
      transport = new StdioClientTransport({
        command: server.command!,
        args: server.args,
        env: { ...getDefaultEnvironment(), ...variables },
        cwd: app.getPath('home'),
        stderr: 'pipe',
      });
      transport.stderr?.on('data', (data) => {
        output = (output + data).slice(-600);
      });
    }
    try {
      // The first start may need to fetch the server, so allow it some time.
      await client.connect(transport, { timeout: 90_000 });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      if (/ENOENT|not recognized/i.test(text + output))
        throw new Error(
          `“${server.command}” isn’t installed on this PC, and this server needs it.`,
        );
      if (server.url && /401|403|unauthorized/i.test(text))
        throw new Error('This server needs a valid access key or sign-in.');
      const last = output.trim().split('\n').at(-1);
      throw new Error(last ? text + ' · ' + last.trim() : text);
    }
    const loadTools = async () => {
      const tools: Tool[] = [];
      let cursor: string | undefined;
      do {
        const page = await client.listTools({ cursor });
        tools.push(...(page.tools as Tool[]));
        cursor = page.nextCursor;
      } while (cursor && tools.length < 500);
      live.tools = tools;
    };
    if (client.getServerCapabilities()?.tools) {
      await loadTools();
      client.setNotificationHandler(
        ToolListChangedNotificationSchema,
        async () => {
          await loadTools().catch(() => {});
          if (current()) this.notify();
        },
      );
    }
    client.onclose = () => {
      if (!current()) return;
      live.state = 'error';
      live.error = 'The server stopped.';
      live.tools = [];
      this.notify();
    };
    live.state = 'ready';
  }
  /** Wait briefly for servers that are still starting. */
  async ready(signal: AbortSignal) {
    if (!this.jobs.size) return;
    await Promise.race([
      Promise.all(this.jobs.values()),
      new Promise((resolve) => {
        setTimeout(resolve, 10_000);
        signal.addEventListener('abort', resolve, { once: true });
      }),
    ]);
  }
  tools() {
    return [...this.live].flatMap(([server, live]) =>
      live.state === 'ready'
        ? live.tools.map((tool) => ({ server, tool }))
        : [],
    );
  }
  async call(
    name: string,
    tool: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ) {
    const client = this.live.get(name)?.client;
    if (!client) throw new Error(name + ' is not connected.');
    const result = await client.callTool(
      { name: tool, arguments: args },
      undefined,
      { signal, timeout: 120_000 },
    );
    const parts = (result.content ?? []) as {
      type: string;
      text?: string;
      resource?: { text?: string; uri?: string };
    }[];
    let text = parts
      .map(
        (part) =>
          part.text ??
          part.resource?.text ??
          `[${part.type}${part.resource?.uri ? ' ' + part.resource.uri : ''}]`,
      )
      .join('\n');
    if (!text && result.structuredContent)
      text = JSON.stringify(result.structuredContent);
    return { text: text || 'Done.', failed: Boolean(result.isError) };
  }
  async close() {
    const clients = [...this.live.values()].map((live) => live.client);
    this.live.clear();
    await Promise.allSettled(clients.map((client) => client?.close()));
  }
}
