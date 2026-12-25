import type { Hardware, SearchProvider, ThinkingLevel } from './chat-types';

export function refreshLibrary() {
  return window.unisonChat.models();
}
const defaults = {
  provider: 'Automatic' as SearchProvider,
  web: true,
  light: false,
  /** Standing instructions sent with every message. */
  instructions: '',
  model: '',
  /** The thinking level last chosen for each model. */
  thinking: {} as Record<string, ThinkingLevel>,
};
function load(): typeof defaults {
  try {
    return { ...defaults, ...JSON.parse(localStorage.preferences ?? '{}') };
  } catch {
    return { ...defaults };
  }
}
export const preferences = load();
export function savePreferences(change: Partial<typeof defaults>) {
  Object.assign(preferences, change);
  localStorage.preferences = JSON.stringify(preferences);
}
export let hardware: Hardware | undefined;
export const hardwareReady = window.unisonChat.hardware().then(
  (found) => {
    hardware = found;
  },
  () => {},
);
/** Memory a download needs once loaded, with room for the conversation. */
export function memoryNeeded(bytes: number) {
  return bytes * 1.1 + 5e8;
}
export type Fit = { runs: boolean; onGpu: boolean; label: string };
/** How a model of this size would run on this PC. */
export function modelFit(bytes: number): Fit {
  const none = { runs: false, onGpu: false, label: '' };
  if (!bytes || !hardware) return none;
  const { vram, ram, sharedMemory } = hardware;
  const needed = memoryNeeded(bytes);
  // The system and other apps keep some of the RAM.
  const spareRam = ram * 0.7;
  if (vram && needed <= vram)
    return { runs: true, onGpu: true, label: 'Runs on your GPU' };
  if (!sharedMemory && vram && needed <= vram + spareRam)
    return { runs: true, onGpu: false, label: 'Uses GPU and RAM, slower' };
  if (!vram && needed <= spareRam)
    return { runs: true, onGpu: false, label: 'Runs on your CPU, slower' };
  return { ...none, label: 'Too large for this PC' };
}
/** Memory chips are sold in binary sizes, so 16 GB shows as 16 GB. */
export function memorySize(bytes: number) {
  return Math.round(bytes / 2 ** 30) + ' GB';
}
export function fileSize(bytes: number) {
  return bytes >= 1e9
    ? (bytes / 1e9).toFixed(1) + ' GB'
    : bytes >= 1e6
      ? Math.round(bytes / 1e6) + ' MB'
      : Math.ceil(bytes / 1e3) + ' KB';
}
/** Drop Electron's prefix so people see only the reason. */
export function errorText(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']*': (\w*Error: )?/,
    '',
  );
}
