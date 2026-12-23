import { app } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Hardware } from './chat-types';

const run = promisify(execFile);
type Gpu = { name: string; memory: number };

// Windows' usual graphics APIs cap memory at 4 GB; the driver's registry entry
// holds the real amount.
async function windowsGpus(): Promise<Gpu[]> {
  const key =
    'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}';
  const query = async (value: string) => {
    const { stdout } = await run('reg', ['query', key, '/s', '/v', value], {
      windowsHide: true,
      timeout: 5000,
    }).catch((error) => ({ stdout: String(error.stdout ?? '') }));
    const found = new Map<string, string>();
    let device = '';
    for (const line of stdout.split(/\r?\n/)) {
      if (line.startsWith('HKEY')) device = line.trim();
      const match = /REG_\w+\s+(.+)$/.exec(line);
      if (device && match) found.set(device, match[1].trim());
    }
    return found;
  };
  const [names, sizes] = await Promise.all([
    query('DriverDesc'),
    query('HardwareInformation.qwMemorySize'),
  ]);
  return [...sizes].map(([device, size]) => ({
    name: names.get(device) ?? 'Graphics card',
    memory: Number(size) || 0,
  }));
}
async function linuxGpus(): Promise<Gpu[]> {
  try {
    const { stdout } = await run(
      'nvidia-smi',
      ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
      { timeout: 5000 },
    );
    return stdout
      .trim()
      .split('\n')
      .map((line) => {
        const [name, memory] = line.split(', ');
        return { name, memory: Number(memory) * 2 ** 20 };
      });
  } catch {}
  const gpus: Gpu[] = [];
  for (const card of await fs.readdir('/sys/class/drm').catch(() => [])) {
    if (!/^card\d+$/.test(card)) continue;
    const memory = await fs
      .readFile(`/sys/class/drm/${card}/device/mem_info_vram_total`, 'utf8')
      .catch(() => '');
    if (memory) gpus.push({ name: 'AMD graphics', memory: Number(memory) });
  }
  return gpus;
}

let fixed: Promise<Omit<Hardware, 'freeDisk'>> | undefined;
async function detect(): Promise<Omit<Hardware, 'freeDisk'>> {
  const ram = os.totalmem();
  const cpus = os.cpus();
  const cpu = (cpus[0]?.model ?? 'Processor')
    .replace(/\((R|TM)\)|\d+-Core Processor|CPU|@.*$/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  let gpus: Gpu[] = [];
  try {
    if (process.platform === 'win32') gpus = await windowsGpus();
    else if (process.platform === 'linux') gpus = await linuxGpus();
    // Apple chips share memory; macOS lets the GPU use roughly 70% of it.
    else if (process.arch === 'arm64')
      gpus = [{ name: cpu + ' GPU', memory: ram * 0.7 }];
  } catch {}
  const best = gpus.sort((a, b) => b.memory - a.memory)[0];
  return {
    gpu: best?.name ?? '',
    vram: best?.memory ?? 0,
    sharedMemory: process.platform === 'darwin',
    ram,
    cpu,
    threads: cpus.length,
  };
}
export async function getHardware(): Promise<Hardware> {
  fixed ??= detect();
  const models =
    process.env.OLLAMA_MODELS ?? path.join(app.getPath('home'), '.ollama');
  const disk = await fs
    .statfs(models)
    .catch(() => fs.statfs(app.getPath('home')))
    .catch(() => undefined);
  return { ...(await fixed), freeDisk: disk ? disk.bavail * disk.bsize : 0 };
}
