import type { Model, ModelInfo, Status, ThinkingValue } from './chat-types';
import { spawn } from 'node:child_process';

const endpoint = 'http://127.0.0.1:11434';
// Hold the model between messages so replies don't wait for it to load again.
const keepAlive = '30m';
type Details = {
  capabilities?: string[];
  model_info?: Record<string, unknown>;
  details?: { family?: string };
  thinking?: { values: ThinkingValue[]; default: ThinkingValue };
  remote_model?: string;
  remote_host?: string;
};
const unavailable =
  'Ollama isn’t running or installed. Unison needs it to run models.';

export async function request(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  method = body === undefined ? 'GET' : 'POST',
) {
  const response = await fetch(endpoint + path, {
    method,
    headers:
      body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(10000),
    redirect: 'error',
  });
  if (!response.ok) {
    const text = await response.text();
    let message = text;
    try {
      message = JSON.parse(text).error ?? text;
    } catch {}
    throw new Error(message || 'Ollama returned ' + response.status);
  }
  return response;
}
let starting: Promise<void> | undefined;
export async function ensureServer() {
  try {
    await request('/api/version', undefined, AbortSignal.timeout(1500));
    return;
  } catch {}
  if (!starting) {
    starting = (async () => {
      const child = spawn('ollama', ['serve'], {
        windowsHide: true,
        detached: true,
        stdio: 'ignore',
      });
      let failed = false;
      child.on('error', () => {
        failed = true;
      });
      child.unref();
      for (let i = 0; i < 20 && !failed; i++) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        try {
          await request('/api/version', undefined, AbortSignal.timeout(600));
          return;
        } catch {}
      }
      throw new Error(unavailable);
    })().finally(() => {
      starting = undefined;
    });
  }
  await starting;
}
const detailsCache = new Map<string, Promise<ModelInfo>>();
const versions = new Map<string, string>();
let inventory: Promise<Model[]> | undefined;
let refreshAt = 0;
export function forgetModels() {
  inventory = undefined;
}
export function installedModels(): Promise<Model[]> {
  if (!inventory || Date.now() >= refreshAt) {
    refreshAt = Date.now() + 3000;
    inventory = loadModels().catch((error) => {
      inventory = undefined;
      throw error;
    });
  }
  return inventory;
}
async function loadModels(): Promise<Model[]> {
  let response: Response;
  try {
    response = await request('/api/tags');
  } catch {
    await ensureServer();
    response = await request('/api/tags');
  }
  const { models } = (await response.json()) as {
    models: {
      name: string;
      size: number;
      digest?: string;
      modified_at?: string;
      remote_model?: string;
      remote_host?: string;
      details?: {
        family?: string;
        quantization_level?: string;
        parameter_size?: string;
      };
    }[];
  };
  const current = new Map(
    models.map((m) => [m.name, m.digest ?? m.modified_at ?? String(m.size)]),
  );
  for (const [name, version] of versions) {
    if (current.get(name) !== version) detailsCache.delete(name);
  }
  versions.clear();
  for (const [name, version] of current) versions.set(name, version);
  return models
    .filter((m) => m.size > 0 && !m.remote_model && !m.remote_host)
    .map((m) => ({
      name: m.name,
      size: m.size,
      family: m.details?.family ?? '',
      quantization: m.details?.quantization_level ?? '',
      parameters: m.details?.parameter_size ?? '',
    }));
}
export async function getModelInfo(name: string): Promise<ModelInfo> {
  const cached = detailsCache.get(name);
  if (cached) return cached;
  const pending = loadModelInfo(name).catch((error) => {
    if (detailsCache.get(name) === pending) detailsCache.delete(name);
    throw error;
  });
  detailsCache.set(name, pending);
  return pending;
}
async function loadModelInfo(name: string): Promise<ModelInfo> {
  const info = (await (
    await request('/api/show', { model: name })
  ).json()) as Details;
  if (info.remote_model || info.remote_host)
    throw new Error('Choose a model installed for local inference.');
  if (info.capabilities && !info.capabilities.includes('completion'))
    throw new Error('This model does not support chat.');
  const values =
    info.thinking?.values ??
    (info.details?.family === 'gptoss'
      ? ['low', 'medium', 'high']
      : info.capabilities?.includes('thinking')
        ? [false, true]
        : [false]);
  const thinking = values
    // With named levels available, a plain "on" would only repeat the default.
    .filter((v) => v !== true || !values.some((v) => typeof v === 'string'))
    .map((value) => ({ label: thinkingLabel(value), value }))
    .sort((a, b) => rank(a.value) - rank(b.value));
  const preferred = info.thinking?.default ?? values.at(-1)!;
  const context = Object.entries(info.model_info ?? {}).find(([key]) =>
    key.endsWith('.context_length'),
  )?.[1];
  return {
    thinking,
    defaultThinking:
      thinking.find((option) => option.value === preferred)?.label ??
      thinking[0].label,
    tools: info.capabilities?.includes('tools') ?? false,
    vision: info.capabilities?.includes('vision') ?? false,
    contextLength: typeof context === 'number' ? context : 0,
  };
}
const strength = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
function rank(value: ThinkingValue) {
  if (typeof value === 'boolean') return value ? 0 : -1;
  const index = strength.indexOf(value.toLowerCase());
  return index < 0 ? strength.length : index;
}
function thinkingLabel(value: ThinkingValue) {
  if (typeof value === 'boolean') return value ? 'On' : 'None';
  if (value.toLowerCase() === 'xhigh') return 'Extra';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

// The context must stay the same for a model, because changing it reloads the
// model. Start roomy and step down only if the model spills out of the GPU.
const contexts = new Map<string, number>();
// Models whose context was raised for a long message; keep it even if slower.
const grown = new Set<string>();
const warming = new Map<string, Promise<void>>();
export function contextSize(name: string, info: ModelInfo) {
  return Math.min(contexts.get(name) ?? 16384, info.contextLength || Infinity);
}
export function growContext(name: string, info: ModelInfo, needed: number) {
  let context = contextSize(name, info);
  while (context < needed && context < 131072) context *= 2;
  grown.add(name);
  contexts.set(name, Math.min(context, info.contextLength || Infinity));
}
function runOptions(name: string, info: ModelInfo) {
  return { num_ctx: contextSize(name, info) };
}
type Running = {
  name: string;
  size: number;
  size_vram: number;
  context_length?: number;
};
async function loadedModels() {
  const { models } = (await (await request('/api/ps')).json()) as {
    models: Running[];
  };
  return models;
}
async function running(name: string) {
  return (await loadedModels()).find((model) => model.name === name);
}
export async function getStatus(): Promise<Status> {
  try {
    const [version, models] = await Promise.all([
      request('/api/version', undefined, AbortSignal.timeout(2000)).then(
        (response) => response.json() as Promise<{ version: string }>,
      ),
      loadedModels(),
    ]);
    return {
      ollama: version.version,
      loaded: models.map((model) => model.name),
    };
  } catch {
    return { ollama: '', loaded: [] };
  }
}
/** Load a model ahead of the first message. */
export function warmModel(name: string): Promise<void> {
  const pending = warming.get(name);
  if (pending) return pending;
  const job = (async () => {
    const info = await getModelInfo(name);
    while (true) {
      const options = runOptions(name, info);
      await (
        await request(
          '/api/generate',
          { model: name, keep_alive: keepAlive, options, stream: false },
          AbortSignal.timeout(300_000),
        )
      ).text();
      used.add(name);
      const loaded = await running(name);
      const spilled =
        loaded && loaded.size_vram > 0 && loaded.size_vram < loaded.size * 0.99;
      if (!spilled || options.num_ctx <= 4096 || grown.has(name)) return;
      contexts.set(name, options.num_ctx / 2);
    }
  })().finally(() => warming.delete(name));
  warming.set(name, job);
  return job;
}
const used = new Set<string>();
/** Give the GPU memory back when the app closes. */
export async function releaseModels() {
  await Promise.allSettled(
    [...used].map(async (model) => {
      if (await running(model))
        await request(
          '/api/generate',
          { model, keep_alive: 0 },
          AbortSignal.timeout(1500),
        );
    }),
  );
}

export type ToolCall = {
  function: { name: string; arguments: Record<string, unknown> };
};
export type PromptMessage = {
  role: string;
  content: string;
  images?: string[];
  thinking?: string;
  tool_calls?: ToolCall[];
  tool_name?: string;
};
type Chunk = {
  message?: { content?: string; thinking?: string; tool_calls?: ToolCall[] };
  done?: boolean;
  eval_count?: number;
  eval_duration?: number;
  error?: string;
};
export async function readLines<T extends { error?: string }>(
  response: Response,
  update: (chunk: T) => void,
) {
  if (!response.body) throw new Error('Ollama returned an empty stream.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  const line = (text: string) => {
    if (!text.trim()) return;
    const chunk = JSON.parse(text) as T;
    if (chunk.error) throw new Error(chunk.error);
    update(chunk);
  };
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      const lines = (
        pending + decoder.decode(part.value, { stream: true })
      ).split('\n');
      pending = lines.pop()!;
      lines.forEach(line);
    }
    line(pending + decoder.decode());
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
export async function streamChat(
  model: string,
  think: ThinkingValue,
  messages: PromptMessage[],
  tools: unknown[] | undefined,
  signal: AbortSignal,
  update: (chunk: Chunk) => void,
) {
  const info = await getModelInfo(model);
  // Reuse a load that is already under way, and stay responsive to Stop.
  const load = warming.get(model);
  if (load)
    await Promise.race([
      load.catch(() => {}),
      new Promise((resolve) =>
        signal.addEventListener('abort', resolve, { once: true }),
      ),
    ]);
  signal.throwIfAborted();
  used.add(model);
  const response = await request(
    '/api/chat',
    {
      model,
      think,
      messages,
      tools,
      stream: true,
      keep_alive: keepAlive,
      options: runOptions(model, info),
    },
    signal,
  );
  let done = false;
  await readLines<Chunk>(response, (chunk) => {
    update(chunk);
    if (chunk.done) done = true;
  });
  if (!done)
    throw new Error('Ollama disconnected before finishing the response.');
}
/** A short answer used behind the scenes, with as little thinking as possible. */
export async function completeText(
  model: string,
  info: ModelInfo,
  prompt: string,
  signal: AbortSignal,
) {
  let text = '';
  await streamChat(
    model,
    info.thinking[0].value,
    [{ role: 'user', content: prompt }],
    undefined,
    signal,
    (chunk) => {
      text += chunk.message?.content ?? '';
    },
  );
  if (!text.trim())
    throw new Error('The model could not condense the earlier messages.');
  return text.trim();
}
