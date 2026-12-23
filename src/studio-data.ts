export const catalog = [
  {
    name: 'Qwen 3.5 4B',
    size: '2.7 GB',
    memory: 4,
    installed: true,
  },
  {
    name: 'Gemma 4 12B',
    size: '7.6 GB',
    memory: 10,
    installed: true,
  },
  {
    name: 'Qwen 3.8 27B',
    size: '16.8 GB',
    memory: 20,
    installed: false,
  },
];
export const library = () => catalog.filter((model) => model.installed);
export const preferences = { provider: 'DuckDuckGo', memory: 16 };
export function memoryFit(required: number) {
  const spare = preferences.memory - required;
  if (spare < 0) return 'Needs ' + -spare + ' GB more';
  return spare === 0 ? 'At memory limit' : spare + ' GB to spare';
}
export const defaultProvider = () => preferences.provider;
