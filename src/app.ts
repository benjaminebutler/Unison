import { createChat } from './renderer';
import {
  errorText,
  fileSize,
  hardware,
  hardwareReady,
  memorySize,
  modelFit,
  preferences,
  refreshLibrary,
  savePreferences,
} from './studio-data';
import { populateChoices } from './choices';
import {
  button,
  currentDownloads,
  downloadList,
  getOllama,
  icon,
  iconButton,
  needsOllama,
  optionsPanel,
  parseModelName,
  row as createRow,
  watchDownloads,
} from './models-page';
import { pluginsPage } from './plugins-page';
import { skillsPage } from './skills-page';
import type {
  CatalogModel,
  CatalogSort,
  CatalogSource,
  Chat,
  ChatMessage,
  SearchProvider,
} from './chat-types';
import type { OpenChat } from './handoff';

const view = document.querySelector<HTMLElement>('#view')!;
const recent = document.querySelector<HTMLElement>('#recent-list')!;
const sidebar = document.querySelector<HTMLElement>('.sidebar')!;
const theme = document.querySelector<HTMLButtonElement>('#theme')!;
const back = document.querySelector<HTMLButtonElement>('#back')!;
const forward = document.querySelector<HTMLButtonElement>('#forward')!;
const template = document.querySelector<HTMLTemplateElement>('#chat-template')!;
type ChatState = {
  record: Chat;
  title: string;
  pinned: boolean;
  /** Built the first time the chat is opened. */
  node?: HTMLElement;
  /** Put in the message box when the chat is built. */
  draft?: OpenChat['draft'];
  dispose: () => void;
};
const chats = new Map<string, ChatState>();
const history: string[] = [];
let cursor = -1;
const names: Record<string, string> = {
  find: 'Find models',
  library: 'My models',
  skills: 'Skills',
  plugins: 'MCP Plugins',
  settings: 'Settings',
};
const panelButton =
  document.querySelector<HTMLButtonElement>('#toggle-sidebar')!;
function togglePanel(open: boolean) {
  document.body.classList.toggle('collapsed', !open);
  sidebar.inert = !open;
  panelButton.title = open ? 'Close sidebar' : 'Open sidebar';
  panelButton.ariaLabel = panelButton.title;
  panelButton.ariaExpanded = String(open);
  panelButton.replaceChildren(
    icon(open ? 'panel-left-close' : 'panel-left-open'),
  );
}
function applyTheme() {
  const light = document.documentElement.classList.toggle('light');
  theme.title = light ? 'Switch to dark mode' : 'Switch to light mode';
  theme.ariaLabel = theme.title;
  savePreferences({ light });
}
function syncCaption() {
  (
    window as Window & {
      unisonAppearance?: { setLight: (light: boolean) => void };
    }
  ).unisonAppearance?.setLight(
    document.documentElement.classList.contains('light'),
  );
}
function toggleTheme() {
  if (
    !document.startViewTransition ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    applyTheme();
    syncCaption();
    return;
  }
  const transition = document.startViewTransition(applyTheme);
  // Change contrast at the midpoint of the renderer's theme crossfade.
  transition.ready.then(() => {
    const fade = document
      .getAnimations()
      .find(
        (animation) =>
          (animation.effect as KeyframeEffect)?.pseudoElement ===
          '::view-transition-new(root)',
      );
    const duration = Number(fade?.effect?.getComputedTiming().duration ?? 0);
    window.setTimeout(syncCaption, duration / 2);
  }, syncCaption);
}
theme.onclick = toggleTheme;
if (preferences.light) {
  applyTheme();
  syncCaption();
}
panelButton.onclick = () => togglePanel(sidebar.inert);
const recentToggle =
  document.querySelector<HTMLButtonElement>('#recent-toggle')!;
recentToggle.onclick = () => {
  recent.hidden = !recent.hidden;
  recentToggle.ariaExpanded = String(!recent.hidden);
};
function renderRecent() {
  recent.replaceChildren();
  const entries = [...chats]
    .reverse()
    .sort(([, a], [, b]) => Number(b.pinned) - Number(a.pinned));
  for (const [key, chat] of entries) {
    if (!chat.title) continue;
    const button = document.createElement('button');
    button.dataset.route = key;
    button.title = chat.title;
    const label = document.createElement('span');
    label.textContent = chat.title;
    button.append(
      icon(
        chat.pinned
          ? 'pin'
          : chat.record.handoff
            ? 'arrow-left-right'
            : 'message-square',
      ),
      label,
    );
    button.oncontextmenu = (event) => {
      event.preventDefault();
      const rect = button.getBoundingClientRect();
      openChatActions(
        key,
        event.clientX || rect.left,
        event.clientY || rect.bottom,
      );
    };
    recent.append(button);
  }
  markActive();
}
const actions = document.querySelector<HTMLElement>('#chat-actions')!;
const edit = document.querySelector<HTMLDialogElement>('#edit-chat')!;
edit.querySelector<HTMLButtonElement>('[value="cancel"]')!.onclick = () =>
  edit.close('cancel');
function openChatActions(key: string, x: number, y: number) {
  const chat = chats.get(key)!;
  const pin = actions.querySelector<HTMLButtonElement>('#pin-chat')!;
  pin.replaceChildren(
    icon(chat.pinned ? 'pin-off' : 'pin'),
    chat.pinned ? 'Unpin chat' : 'Pin chat',
  );
  pin.onclick = async () => {
    actions.hidePopover();
    try {
      await window.unisonChat.editChat(key, { pinned: !chat.pinned });
      chat.pinned = !chat.pinned;
      renderRecent();
    } catch (error) {
      explain('Couldn’t change this chat', error);
    }
  };
  actions.querySelector<HTMLButtonElement>('#rename-chat')!.onclick = () =>
    editChat(key, false);
  actions.querySelector<HTMLButtonElement>('#delete-chat')!.onclick = () =>
    editChat(key, true);
  actions.showPopover();
  actions.style.left =
    Math.max(8, Math.min(x, innerWidth - actions.offsetWidth - 8)) + 'px';
  actions.style.top =
    Math.max(8, Math.min(y, innerHeight - actions.offsetHeight - 8)) + 'px';
  pin.focus({ preventScroll: true });
}

/** Say why something failed, in the same dialog the user just used. */
function explain(title: string, error: unknown) {
  const confirm = edit.querySelector<HTMLButtonElement>('[value="confirm"]')!;
  const input = edit.querySelector('input')!;
  const detail = edit.querySelector('p')!;
  edit.querySelector('h2')!.textContent = title;
  detail.hidden = false;
  detail.textContent = errorText(error);
  input.hidden = input.disabled = true;
  confirm.textContent = 'OK';
  confirm.classList.remove('danger');
  edit.onclose = null;
  edit.showModal();
}
function confirmDelete(title: string, text: string, action: () => void) {
  const input = edit.querySelector('input')!;
  const confirm = edit.querySelector<HTMLButtonElement>('[value="confirm"]')!;
  const detail = edit.querySelector('p')!;
  edit.querySelector('h2')!.textContent = title;
  detail.hidden = false;
  detail.textContent = text;
  input.hidden = input.disabled = true;
  confirm.textContent = 'Delete';
  confirm.classList.add('danger');
  edit.returnValue = '';
  edit.onclose = () => {
    if (edit.returnValue === 'confirm') action();
  };
  edit.showModal();
}

function editChat(key: string, deleting: boolean) {
  actions.hidePopover();
  const chat = chats.get(key)!;
  const input = edit.querySelector('input')!;
  const confirm = edit.querySelector<HTMLButtonElement>('[value="confirm"]')!;
  edit.querySelector('h2')!.textContent = deleting
    ? 'Delete chat?'
    : 'Rename chat';
  const detail = edit.querySelector('p')!;
  detail.hidden = !deleting;
  detail.textContent = deleting
    ? 'Remove “' + chat.title + '” from your chats permanently?'
    : '';
  input.value = chat.title;
  input.hidden = input.disabled = deleting;
  confirm.textContent = deleting ? 'Delete' : 'Save';
  confirm.classList.toggle('danger', deleting);
  edit.returnValue = '';
  const apply = async () => {
    if (deleting) {
      await window.unisonChat.deleteChat(key);
      chat.dispose();
      chats.delete(key);
      const current = history[cursor];
      const retained: string[] = [];
      let newCursor = 0;
      history.forEach((route, index) => {
        if (route === key || route === retained.at(-1)) return;
        retained.push(route);
        if (index <= cursor) newCursor = retained.length - 1;
      });
      history.splice(0, history.length, ...retained);
      if (!history.length) history.push(newChat());
      cursor = newCursor;
      if (current === key) void show();
      else updateArrows();
    } else {
      await window.unisonChat.editChat(key, { title: input.value.trim() });
      chat.title = chat.record.title = input.value.trim();
    }
    renderRecent();
  };
  edit.onclose = () => {
    if (edit.returnValue !== 'confirm') return;
    apply().catch((error) =>
      explain(
        deleting ? 'Couldn’t delete this chat' : 'Couldn’t rename this chat',
        error,
      ),
    );
  };
  edit.showModal();
  if (!deleting) input.select();
}
function markActive() {
  sidebar
    .querySelectorAll<HTMLButtonElement>('[data-route]')
    .forEach((button) =>
      button.toggleAttribute(
        'data-active',
        button.dataset.route === history[cursor],
      ),
    );
}
function newChat(saved?: Chat, start: OpenChat = {}) {
  const record: Chat = saved ?? {
    id: crypto.randomUUID(),
    title: '',
    pinned: false,
    model: start.model ?? '',
    thinking: start.thinking ?? '',
  };
  const state: ChatState = {
    record,
    title: record.title,
    pinned: record.pinned,
    draft: start.draft,
    dispose: () => {},
  };
  chats.set(record.id, state);
  if (!saved) buildChat(state, []);
  return record.id;
}
function buildChat(state: ChatState, messages: ChatMessage[]) {
  const node = template.content.firstElementChild!.cloneNode(
    true,
  ) as HTMLElement;
  state.node = node;
  state.dispose = createChat(
    node,
    state.record,
    messages,
    (title) => {
      if (!state.title) state.title = title.replace(/\s+/g, ' ').slice(0, 68);
      renderRecent();
    },
    state.draft,
  );
  state.draft = undefined;
  return node;
}
function navigate(route: string) {
  const key = route === 'new' ? newChat() : route;
  if (history[cursor] === key) return;
  history.splice(cursor + 1, Infinity, key);
  cursor++;
  void show();
}
async function show() {
  view
    .querySelector<HTMLButtonElement>(
      '.chat-search:not([hidden]) .close-search',
    )
    ?.click();
  const key = history[cursor],
    chat = chats.get(key);
  updateArrows();
  markActive();
  if (!chat) {
    view.replaceChildren(page(key));
    return;
  }
  if (!chat.node) {
    let messages: ChatMessage[];
    try {
      messages = await window.unisonChat.messages(key);
    } catch (error) {
      if (history[cursor] === key)
        view.textContent = 'Could not open this chat: ' + errorText(error);
      return;
    }
    if (chats.get(key) !== chat) return;
    if (!chat.node) buildChat(chat, messages);
    // Another page may have been opened while the messages were loading.
    if (history[cursor] !== key) return;
  }
  const node = chat.node!;
  view.replaceChildren(node);
  node.dispatchEvent(new Event('chat-visible'));
  node.querySelector('textarea')!.focus({ preventScroll: true });
  const transcript = node.querySelector<HTMLElement>('.messages')!;
  transcript.scrollTop = transcript.scrollHeight;
}
function updateArrows() {
  back.disabled = cursor === 0;
  forward.disabled = cursor === history.length - 1;
}
back.onclick = () => {
  if (cursor > 0) {
    cursor--;
    void show();
  }
};
forward.onclick = () => {
  if (cursor < history.length - 1) {
    cursor++;
    void show();
  }
};
sidebar.addEventListener('click', (e) => {
  const key = (e.target as Element).closest<HTMLElement>('[data-route]')
    ?.dataset.route;
  if (key) navigate(key);
});
let catalogQuery = '';
let catalogSource: CatalogSource = 'Hugging Face';
let catalogSort: CatalogSort = 'Trending';
function hardwareSummary() {
  const list = document.createElement('div');
  list.className = 'specs';
  list.ariaLabel = 'This PC';
  list.setAttribute('role', 'group');
  void hardwareReady.then(() => {
    if (!hardware) return list.remove();
    const { gpu, vram, ram, cpu, threads, freeDisk, sharedMemory } = hardware;
    const spec = (name: string, title: string, detail: string) => {
      const item = document.createElement('div');
      const text = document.createElement('div');
      const strong = document.createElement('strong');
      strong.textContent = title;
      const small = document.createElement('small');
      small.textContent = small.title = detail;
      text.append(strong, small);
      item.append(icon(name), text);
      list.append(item);
    };
    spec(
      'gpu',
      vram ? memorySize(vram) + (sharedMemory ? ' shared' : ' VRAM') : 'No GPU',
      gpu || 'Models run on the CPU',
    );
    spec('memory-stick', memorySize(ram) + ' RAM', 'System memory');
    spec('cpu', threads + ' threads', cpu);
    if (freeDisk)
      spec('hard-drive', fileSize(freeDisk) + ' free', 'Disk space');
  });
  return list;
}
function page(key: string) {
  const section = document.createElement('section');
  section.className = 'page';
  const heading = document.createElement('h1');
  heading.textContent = names[key];
  section.append(heading);
  function note(text: string) {
    const p = document.createElement('p');
    p.textContent = text;
    section.append(p);
  }
  function row(
    name: string,
    detail: string,
    action: HTMLElement,
    parent: HTMLElement = section,
  ) {
    const element = createRow(name, detail, action);
    parent.append(element);
    return element;
  }
  function preferencePicker(
    label: string,
    options: string[],
    current: string,
    set: (value: string) => void,
  ) {
    const trigger = document.createElement('button');
    trigger.className = 'provider-trigger';
    trigger.ariaLabel = label;
    const selected = document.createElement('span');
    selected.textContent = current;
    trigger.append(selected, icon('chevron-down'));
    const menu = document.createElement('div');
    menu.className = 'picker provider-picker';
    menu.popover = 'auto';
    trigger.popoverTargetElement = menu;
    const list = document.createElement('fieldset');
    list.className = 'model-list';
    const legend = document.createElement('legend');
    legend.textContent = label;
    list.append(legend);
    menu.append(list);
    populateChoices(list, label, options, current, (value) => {
      selected.textContent = value;
      set(value);
      menu.hidePopover();
      trigger.focus();
    });
    section.append(menu);
    return trigger;
  }
  if (key === 'find') {
    section.classList.add('catalog');
    const sorts: CatalogSort[] = ['Trending', 'Most downloaded', 'Newest'];
    const sort = preferencePicker('Sort by', sorts, catalogSort, (value) => {
      catalogSort = value as CatalogSort;
      limit = pageSize;
      void load();
    });
    const top = document.createElement('div');
    top.className = 'catalog-heading';
    top.append(heading, sort);
    section.prepend(top);
    const specs = hardwareSummary();
    const searchBox = document.createElement('label');
    searchBox.className = 'search-box';
    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'Search free models…';
    search.ariaLabel = 'Search models';
    search.value = catalogQuery;
    searchBox.append(icon('search'), search);
    const filters = document.createElement('div');
    filters.className = 'filters';
    const count = document.createElement('small');
    count.setAttribute('role', 'status');
    const results = document.createElement('div');
    results.className = 'results';
    const more = button('Load more', () => {
      limit += pageSize;
      void load(true);
    });
    more.className = 'load-more';
    more.hidden = true;
    section.append(specs, searchBox, filters, results, more);
    const sources: CatalogSource[] = ['Hugging Face', 'Ollama'];
    const pageSize = 40;
    let limit = pageSize;
    let fitsOnly = false;
    let models: CatalogModel[] = [];
    let installed = new Set<string>();
    const pick = (name: string, action: () => void) => {
      const el = button(name, action);
      filters.append(el);
      return el;
    };
    const sourceButtons = sources.map((name) =>
      pick(name, () => {
        catalogSource = name;
        limit = pageSize;
        void load();
      }),
    );
    const fits = pick('Runs on this PC', () => {
      fitsOnly = !fitsOnly;
      refresh();
    });
    filters.append(count);
    const message = (text: string, action?: HTMLElement) => {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.append(text, ...(action ? [action] : []));
      results.replaceChildren(empty);
    };
    function refresh() {
      sourceButtons.forEach((el, i) => {
        el.ariaPressed = String(sources[i] === catalogSource);
      });
      fits.ariaPressed = String(fitsOnly);
      const matches = models.filter(
        (item) => !fitsOnly || modelFit(item.estimate).runs,
      );
      count.textContent =
        matches.length + (matches.length === 1 ? ' model' : ' models');
      if (!matches.length) {
        message(
          'No matching models',
          button('Clear filters', () => {
            search.value = catalogQuery = '';
            fitsOnly = false;
            void load();
            search.focus();
          }),
        );
        return;
      }
      results.replaceChildren(
        ...matches.map((item) => {
          const action = document.createElement('button');
          action.append(icon('download'), 'Download');
          action.ariaExpanded = 'false';
          action.ariaLabel = 'Download options for ' + item.id;
          const actions = document.createElement('div');
          actions.className = 'row-actions';
          actions.append(
            button('Details', () => void window.unisonChat.openLink(item.page)),
            action,
          );
          const entry = createRow(
            item.id,
            item.estimate
              ? (item.source === 'Ollama' ? 'From about ' : 'About ') +
                  fileSize(item.estimate) +
                  ' at 4-bit · ' +
                  modelFit(item.estimate).label
              : 'Open the download options to see sizes',
            actions,
          );
          const about = document.createElement('small');
          about.className = 'description';
          about.textContent = item.detail;
          entry.firstElementChild!.append(about);
          entry.prepend(icon('layers-2'));
          let panel: HTMLElement | undefined;
          action.onclick = () => {
            if (panel) {
              panel.remove();
              panel = undefined;
            } else {
              panel = optionsPanel(item.source, item.id, installed);
              entry.after(panel);
            }
            action.ariaExpanded = String(Boolean(panel));
          };
          return entry;
        }),
      );
    }
    let latest = 0;
    async function load(adding = false) {
      const ticket = ++latest;
      const before = models.length;
      more.disabled = true;
      sourceButtons.forEach((el, i) => {
        el.ariaPressed = String(sources[i] === catalogSource);
      });
      count.textContent = 'Loading…';
      try {
        const [found] = await Promise.all([
          window.unisonChat.searchCatalog(
            catalogSource,
            catalogQuery,
            catalogSort,
            limit,
          ),
          hardwareReady,
        ]);
        if (ticket !== latest) return;
        models = found;
        more.disabled = false;
        more.hidden =
          catalogSource === 'Ollama' ||
          limit >= 400 ||
          (adding ? found.length <= before : found.length < pageSize / 4);
        refresh();
      } catch (error) {
        if (ticket !== latest) return;
        count.textContent = '';
        more.hidden = true;
        message(
          errorText(error),
          button('Try again', () => void load()),
        );
      }
    }
    let typing = 0;
    search.oninput = () => {
      catalogQuery = search.value;
      limit = pageSize;
      clearTimeout(typing);
      typing = window.setTimeout(() => void load(), 300);
    };
    void refreshLibrary().then(
      (list) => {
        for (const model of list) installed.add(model.name.toLowerCase());
      },
      () => {},
    );
    void load();
    note(
      'Free downloads, no account needed. Fit is estimated from your hardware and leaves room for the conversation.',
    );
  } else if (key === 'library') {
    section.classList.add('library');
    const refreshButton = iconButton(
      'refresh-cw',
      'Refresh models',
      () => void load(true),
    );
    const actions = document.createElement('div');
    actions.className = 'heading-actions';
    actions.append(
      button('Browse models', () => navigate('find')),
      refreshButton,
    );
    const top = document.createElement('div');
    top.className = 'catalog-heading';
    top.append(heading, actions);
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.textContent = 'Loading installed models…';

    const form = document.createElement('form');
    form.className = 'search-box';
    const input = document.createElement('input');
    input.placeholder =
      'Add from Hugging Face or Ollama: paste a link or name…';
    input.ariaLabel = 'Add a model';
    const add = document.createElement('button');
    add.append('Add');
    form.append(icon('download'), input, add);
    const adding = document.createElement('div');
    const installed = new Set<string>();
    form.onsubmit = (event) => {
      event.preventDefault();
      if (!input.value.trim()) return;
      const target = parseModelName(input.value);
      if ('query' in target) {
        catalogQuery = target.query;
        navigate('find');
      } else if (target.name) {
        adding.replaceChildren();
        window.unisonChat.download(target.name).then(
          () => {
            input.value = '';
          },
          (error) => {
            status.textContent = errorText(error);
          },
        );
      } else
        adding.replaceChildren(
          optionsPanel(target.source, target.id, installed),
        );
    };
    const list = document.createElement('div');
    section.append(top, status, form, downloadList(), adding, list);
    async function load(turn = false) {
      if (turn) refreshButton.ariaBusy = 'true';
      try {
        // Keep the spinner up long enough to be seen on a fast refresh.
        const [models, { loaded }] = await Promise.all([
          refreshLibrary(),
          window.unisonChat.status(),
          hardwareReady,
          turn && new Promise((resolve) => setTimeout(resolve, 450)),
        ]);
        installed.clear();
        for (const model of models) installed.add(model.name.toLowerCase());
        status.textContent = models.length
          ? models.length +
            (models.length === 1 ? ' model' : ' models') +
            ' on this PC · ' +
            fileSize(models.reduce((sum, model) => sum + model.size, 0))
          : 'No models yet. Add one below or browse the free catalog.';
        list.replaceChildren(
          ...models.map((model) => {
            const remove = document.createElement('button');
            remove.className = 'icon-button';
            remove.append(icon('trash-2'));
            remove.title = remove.ariaLabel = 'Delete ' + model.name;
            remove.onclick = () =>
              confirmDelete(
                'Delete model?',
                'Remove “' +
                  model.name +
                  '” (' +
                  fileSize(model.size) +
                  ') from this PC? You would need to download it again.',
                async () => {
                  try {
                    await window.unisonChat.deleteModel(model.name);
                    await load();
                  } catch (error) {
                    status.textContent = errorText(error);
                  }
                },
              );
            const actions = document.createElement('div');
            actions.className = 'row-actions';
            actions.append(
              button('Chat', () => {
                savePreferences({ model: model.name });
                navigate('new');
              }),
              remove,
            );
            const entry = createRow(
              model.name,
              [
                loaded.includes(model.name) && 'Loaded',
                fileSize(model.size),
                model.parameters,
                model.quantization,
                modelFit(model.size).label,
              ]
                .filter(Boolean)
                .join(' · '),
              actions,
            );
            void window.unisonChat.modelInfo(model.name).then(
              (info) => {
                const abilities = document.createElement('small');
                abilities.textContent = [
                  info.thinking.length > 1 && 'Thinking',
                  info.vision && 'Images',
                  info.tools && 'Tools',
                  info.contextLength &&
                    Math.round(info.contextLength / 1024) + 'K context',
                ]
                  .filter(Boolean)
                  .join(' · ');
                entry.firstElementChild!.append(abilities);
              },
              () => {},
            );
            return entry;
          }),
        );
      } catch (error) {
        status.textContent = errorText(error) + ' ';
        if (needsOllama(error)) status.append(getOllama());
      } finally {
        refreshButton.ariaBusy = 'false';
      }
    }
    let finished = -1;
    watchDownloads(list, () => {
      const done = currentDownloads().filter((d) => d.state === 'done').length;
      if (done !== finished) void load();
      finished = done;
    });
  } else if (key === 'settings') {
    section.classList.add('settings');
    note('Preferences are saved on this PC.');
    const provider = preferencePicker(
      'Search provider',
      ['Automatic', 'DuckDuckGo', 'Bing', 'Wikipedia'],
      preferences.provider,
      (value) => {
        savePreferences({ provider: value as SearchProvider });
      },
    );
    row(
      'Search provider',
      'All free, no key needed. Automatic tries DuckDuckGo first, then the others.',
      provider,
    );
    const about = document.createElement('textarea');
    about.className = 'instructions';
    about.ariaLabel = 'Custom instructions';
    about.placeholder =
      'For example: I work in TypeScript. Keep answers short.';
    about.value = preferences.instructions;
    about.maxLength = 4000;
    about.oninput = () => savePreferences({ instructions: about.value });
    const custom = row(
      'Custom instructions',
      'Every model sees these in every chat.',
      about,
    );
    custom.classList.add('stacked');
    row(
      'Appearance',
      'Choose a light or dark workspace.',
      button('Change theme', toggleTheme),
    );
    const engine = document.createElement('div');
    const server = row('Ollama', 'Checking…', engine);
    void window.unisonChat.status().then(({ ollama, loaded }) => {
      server.querySelector('small')!.textContent = ollama
        ? 'Version ' +
          ollama +
          ' · ' +
          (loaded.length ? loaded.join(', ') + ' loaded' : 'No model loaded')
        : 'Not running. Unison needs it to run models.';
      if (!ollama) engine.append(getOllama());
    });
  } else if (key === 'skills') skillsPage(section, heading, confirmDelete);
  else pluginsPage(section, heading, confirmDelete);
  return section;
}
if (matchMedia('(max-width: 580px)').matches) togglePanel(false);
document.addEventListener('open-page', (event) =>
  navigate((event as CustomEvent<string>).detail),
);
document.addEventListener('open-chat', (event) => {
  const start = (event as CustomEvent<OpenChat>).detail;
  const key = newChat(start.chat, start);
  renderRecent();
  navigate(key);
});
document.addEventListener('keydown', (event) => {
  if (
    !(event.ctrlKey || event.metaKey) ||
    event.altKey ||
    event.shiftKey ||
    document.querySelector('dialog[open]')
  )
    return;
  const key = event.key.toLowerCase();
  if (key === 'n') {
    event.preventDefault();
    navigate('new');
  }
});
// A file dropped outside the composer should not replace the app.
for (const type of ['dragover', 'drop'])
  document.addEventListener(type, (event) => event.preventDefault());
window.unisonChat.onTitle(({ id, title }) => {
  const chat = chats.get(id);
  if (!chat) return;
  chat.title = chat.record.title = title;
  renderRecent();
});
async function restoreChats() {
  try {
    const saved = await window.unisonChat.listChats();
    for (const chat of saved) newChat(chat);
    renderRecent();
    navigate(saved.at(-1)?.id ?? 'new');
  } catch (error) {
    view.textContent =
      'Could not open the chat database: ' + (error as Error).message;
  }
}
void restoreChats();
