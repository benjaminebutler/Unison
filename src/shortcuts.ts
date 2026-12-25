import { icon } from './models-page';

export type Shortcut = {
  name: string;
  detail: string;
  icon: string;
  run: () => void;
};

/** A list that opens when a message starts with "/", driven by the keyboard. */
export function attachShortcuts(
  box: HTMLElement,
  input: HTMLTextAreaElement,
  load: () => Promise<Shortcut[]>,
) {
  const list = document.createElement('div');
  list.className = 'shortcuts';
  list.id = 'shortcuts-' + crypto.randomUUID();
  list.setAttribute('role', 'listbox');
  list.ariaLabel = 'Shortcuts';
  list.hidden = true;
  box.append(list);
  input.setAttribute('aria-controls', list.id);
  let shown: Shortcut[] = [];
  let index = 0;
  let latest = 0;

  function close() {
    latest++;
    list.hidden = true;
    shown = [];
    input.removeAttribute('aria-activedescendant');
  }
  function choose(shortcut: Shortcut) {
    close();
    input.value = '';
    shortcut.run();
    input.dispatchEvent(new Event('input'));
  }
  function mark(next: number) {
    index = (next + shown.length) % shown.length;
    [...list.children].forEach((item, i) => {
      item.ariaSelected = String(i === index);
      if (i !== index) return;
      item.scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', item.id);
    });
  }
  async function update() {
    const typed = /^\/([^\n/]{0,40})$/.exec(input.value)?.[1].toLowerCase();
    if (typed === undefined) {
      if (!list.hidden) close();
      return;
    }
    const ticket = ++latest;
    const all = await load();
    if (ticket !== latest) return;
    shown = all.filter((item) => item.name.toLowerCase().includes(typed));
    if (!shown.length) return close();
    list.replaceChildren(
      ...shown.map((item, i) => {
        const option = document.createElement('div');
        option.id = list.id + '-' + i;
        option.setAttribute('role', 'option');
        const name = document.createElement('strong');
        name.textContent = item.name;
        const detail = document.createElement('small');
        detail.textContent = item.detail;
        option.append(icon(item.icon), name, detail);
        // Keep the message box focused.
        option.onpointerdown = (event) => event.preventDefault();
        option.onclick = () => choose(item);
        option.onpointermove = () => {
          if (i !== index) mark(i);
        };
        return option;
      }),
    );
    list.hidden = false;
    mark(0);
  }
  input.addEventListener('input', () => void update());
  input.addEventListener('blur', close);
  // Runs before the message box's own keys, so Enter picks instead of sending.
  input.addEventListener(
    'keydown',
    (event) => {
      if (list.hidden || event.isComposing) return;
      if (event.key === 'ArrowDown') mark(index + 1);
      else if (event.key === 'ArrowUp') mark(index - 1);
      else if (event.key === 'Enter' || event.key === 'Tab')
        choose(shown[index]);
      else if (event.key === 'Escape') close();
      else return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    { capture: true },
  );
}
