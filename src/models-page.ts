import {
  errorText,
  fileSize,
  hardware,
  hardwareReady,
  modelFit,
} from './studio-data';
import type { CatalogSource, Download, DownloadOption } from './chat-types';

export function icon(name: string) {
  const element = document.createElement('i');
  element.className = 'icon i-' + name;
  element.ariaHidden = 'true';
  return element;
}
export function button(text: string, action: () => void) {
  const element = document.createElement('button');
  element.textContent = text;
  element.onclick = action;
  return element;
}
export function iconButton(name: string, label: string, action: () => void) {
  const element = button('', action);
  element.className = 'icon-button';
  element.title = element.ariaLabel = label;
  element.append(icon(name));
  return element;
}
export function toggle(
  label: string,
  on: boolean,
  change: (on: boolean) => unknown,
) {
  const control = document.createElement('label');
  control.className = 'toggle';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.ariaLabel = label;
  input.checked = on;
  input.onchange = () => void change(input.checked);
  const thumb = document.createElement('span');
  thumb.className = 'switch';
  control.append(input, thumb);
  return control;
}
export function needsOllama(error: unknown) {
  return /Ollama isn’t running/.test(errorText(error));
}
export function getOllama() {
  return button(
    'Get Ollama',
    () => void window.unisonChat.openLink('https://ollama.com/download'),
  );
}
export function row(name: string, detail: string, action: HTMLElement) {
  const element = document.createElement('div');
  element.className = 'list-row';
  const body = document.createElement('div');
  const title = document.createElement('strong'),
    meta = document.createElement('small');
  title.textContent = name;
  meta.textContent = detail;
  body.append(title, meta);
  element.append(body, action);
  return element;
}

let downloads: Download[] = [];
const listeners = new Set<{ owner: HTMLElement; update: () => void }>();
function publish(next: Download[]) {
  downloads = next;
  for (const listener of listeners) {
    // Pages are rebuilt on every visit, so drop the ones no longer shown.
    if (listener.owner.isConnected) listener.update();
    else listeners.delete(listener);
  }
}
window.unisonChat.onDownloads(publish);
void window.unisonChat.downloads().then(publish);

/** Call `update` now and whenever downloads change while `owner` is shown. */
export function watchDownloads(owner: HTMLElement, update: () => void) {
  update();
  // Wait for the owner to be attached before it can be considered gone.
  requestAnimationFrame(() => listeners.add({ owner, update }));
}
export function currentDownloads() {
  return downloads;
}
export function isInstalled(installed: Set<string>, name: string) {
  const find = (name.includes(':') ? name : name + ':latest').toLowerCase();
  return (
    installed.has(find) ||
    downloads.some((d) => d.state === 'done' && d.name === name)
  );
}
export function percent(item: Download) {
  return item.total ? Math.floor((item.completed / item.total) * 100) : 0;
}

function recommended(options: DownloadOption[]) {
  // A version that stays on the GPU is several times faster.
  const onGpu = options.filter((o) => modelFit(o.size).onGpu);
  const fits = onGpu.length
    ? onGpu
    : options.filter((o) => modelFit(o.size).runs);
  return (
    fits.find((o) => o.note === 'Default') ??
    fits.find((o) => /q4_k_(m|xl)$/i.test(o.label)) ??
    fits.findLast((o) => !/full precision/i.test(o.note)) ??
    undefined
  );
}

/** The sizes a model can be downloaded in, with live progress. */
export function optionsPanel(
  source: CatalogSource,
  id: string,
  installed: Set<string>,
) {
  const panel = document.createElement('div');
  panel.className = 'options';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.textContent = 'Loading download options…';
  panel.append(status);
  void Promise.all([
    window.unisonChat.downloadOptions(source, id),
    hardwareReady,
  ]).then(
    ([options]) => {
      if (!options.length) {
        status.textContent =
          'No downloads here work with Ollama. Try another version of this model.';
        return;
      }
      const best = recommended(options);
      panel.replaceChildren();
      const ordered = best
        ? [best, ...options.filter((option) => option !== best)]
        : options;
      for (const option of ordered) {
        const action = document.createElement('button');
        const text = document.createElement('span');
        action.append(icon('download'), text);
        const entry = row(
          option.label,
          [
            option.size && fileSize(option.size),
            option.note,
            hardware && option.size > hardware.freeDisk && hardware.freeDisk
              ? 'Not enough disk space'
              : modelFit(option.size).label,
          ]
            .filter(Boolean)
            .join(' · '),
          action,
        );
        if (option === best) {
          const tag = document.createElement('em');
          tag.textContent = 'Recommended';
          entry.querySelector('strong')!.append(' ', tag);
        }
        const detail = entry.querySelector('small')!;
        const about = detail.textContent;
        action.onclick = () =>
          void window.unisonChat.download(option.name).catch((error) => {
            detail.textContent = errorText(error);
          });
        panel.append(entry);
        watchDownloads(entry, () => {
          const item = downloads.find((d) => d.name === option.name);
          const have = isInstalled(installed, option.name);
          action.disabled = have || item?.state === 'active';
          text.textContent = have
            ? 'Installed'
            : item?.state === 'active'
              ? item.total
                ? percent(item) + '%'
                : 'Starting…'
              : item?.state === 'error'
                ? 'Retry'
                : 'Download';
          action.ariaLabel = text.textContent + ' ' + option.label;
          detail.textContent = item?.state === 'error' ? item.status : about;
        });
      }
    },
    (error) => {
      status.textContent = errorText(error);
    },
  );
  return panel;
}

/** Active and failed downloads, updated in place so controls keep focus. */
export function downloadList() {
  const list = document.createElement('div');
  const rows = new Map<string, HTMLElement>();
  watchDownloads(list, () => {
    const shown = downloads.filter((item) => item.state !== 'done');
    for (const [name, element] of rows)
      if (!shown.some((item) => item.name === name)) {
        element.remove();
        rows.delete(name);
      }
    for (const item of shown) {
      let element = rows.get(item.name);
      if (!element) {
        const actions = document.createElement('div');
        actions.className = 'row-actions';
        actions.append(
          button('Retry', () => void window.unisonChat.download(item.name)),
          button(
            'Cancel',
            () => void window.unisonChat.cancelDownload(item.name),
          ),
        );
        element = row(item.name, '', actions);
        const bar = document.createElement('progress');
        bar.ariaLabel = 'Download progress for ' + item.name;
        bar.max = 100;
        element.firstElementChild!.append(bar);
        (element.firstElementChild as HTMLElement).style.flex = '1';
        rows.set(item.name, element);
        list.append(element);
      }
      const failed = item.state === 'error';
      element.querySelector('small')!.textContent =
        failed || !item.total
          ? item.status
          : `${item.status} · ${fileSize(item.completed)} of ${fileSize(item.total)} · ${percent(item)}%`;
      const bar = element.querySelector('progress')!;
      bar.hidden = failed;
      bar.style.display = failed ? 'none' : '';
      bar.value = percent(item);
      const [retry, cancel] = element.querySelectorAll('button');
      retry.style.display = failed ? '' : 'none';
      cancel.textContent = failed ? 'Dismiss' : 'Cancel';
    }
  });
  return list;
}

/** Understand a pasted Hugging Face or Ollama link, or a model name. */
export function parseModelName(
  text: string,
): { source: CatalogSource; id: string; name?: string } | { query: string } {
  const value = text
    .trim()
    .replace(/^ollama\s+(run|pull)\s+/i, '')
    .replace(/^https?:\/\/(www\.)?/i, '')
    .replace(/[?#].*$/, '')
    .replace(/\/$/, '');
  const hub =
    /^(?:hf\.co|huggingface\.co)\/([\w.-]+\/[\w.-]+)(:[\w.-]+)?/i.exec(value);
  if (hub)
    return {
      source: 'Hugging Face',
      id: hub[1],
      name: hub[2] && 'hf.co/' + hub[1] + hub[2],
    };
  const library =
    /^ollama\.com\/(?:library\/)?([\w.-]+(?:\/[\w.-]+)?)(:[\w.-]+)?/i.exec(
      value,
    );
  if (library)
    return {
      source: 'Ollama',
      id: library[1],
      name: library[2] && library[1] + library[2],
    };
  if (/^[\w.-]+(\/[\w.-]+)?:[\w.-]+$/.test(value))
    return { source: 'Ollama', id: value.split(':')[0], name: value };
  if (/^[\w.-]+\/[\w.-]+$/.test(value))
    return { source: 'Hugging Face', id: value };
  return { query: value };
}
