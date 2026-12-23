const sources = new WeakMap<HTMLElement, string>();

export function rememberMessage(article: HTMLElement, text: string) {
  sources.set(article, text);
}

function markdown(messages: HTMLElement) {
  return Array.from(
    messages.querySelectorAll<HTMLElement>('article:not([hidden])'),
    (article) => {
      const author = article.classList.contains('outgoing')
        ? 'You'
        : article.querySelector('small')!.textContent;
      return '## ' + author + '\n\n' + sources.get(article);
    },
  ).join('\n\n');
}

export function attachChatTools(compose: HTMLElement, messages: HTMLElement) {
  const form = compose.querySelector<HTMLFormElement>('.chat-search')!;
  const input = form.querySelector('input')!;
  const count = form.querySelector('output')!;
  const feedback = compose.querySelector<HTMLElement>('.chat-feedback')!;
  const find = compose.querySelector<HTMLButtonElement>('.find-chat')!;
  const copy = compose.querySelector<HTMLButtonElement>('.copy-chat')!;
  let feedbackTimer: number;
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(markdown(messages));
      feedback.textContent = 'Markdown copied';
    } catch {
      feedback.textContent = 'Couldn’t copy chat';
    }
    clearTimeout(feedbackTimer);
    feedbackTimer = window.setTimeout(() => (feedback.textContent = ''), 1500);
  };

  let matches: Range[] = [];
  let index = 0;
  function reveal(delta: number) {
    CSS.highlights.delete('chat-match');
    if (!matches.length) {
      count.value = input.value ? 'No matches' : '';
      return;
    }
    index = (index + delta + matches.length) % matches.length;
    const range = matches[index];
    CSS.highlights.set('chat-match', new Highlight(range));
    count.value = index + 1 + ' / ' + matches.length;
    const bounds = messages.getBoundingClientRect();
    const composer = compose
      .querySelector('.chat-box')!
      .getBoundingClientRect();
    messages.scrollTop +=
      range.getBoundingClientRect().top - (bounds.top + composer.top) / 2;
  }
  function search() {
    matches = [];
    index = 0;
    if (input.value) {
      const pattern = new RegExp(RegExp.escape(input.value), 'giu');
      const nodes = document.createTreeWalker(messages, NodeFilter.SHOW_TEXT);
      while (nodes.nextNode()) {
        const node = nodes.currentNode;
        if (
          node.parentElement?.closest(
            'footer,header,button,.reply > small,[hidden]',
          )
        )
          continue;
        for (const match of node.textContent!.matchAll(pattern)) {
          const range = new Range();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          matches.push(range);
        }
      }
    }
    reveal(0);
  }
  const observer = new MutationObserver(search);
  find.onclick = () => {
    form.hidden = false;
    input.focus();
    input.select();
    observer.observe(messages, { childList: true, subtree: true });
    search();
  };
  const close = form.querySelector<HTMLButtonElement>('.close-search')!;
  close.onclick = () => {
    observer.disconnect();
    CSS.highlights.delete('chat-match');
    form.hidden = true;
    matches = [];
    find.focus();
  };
  input.oninput = search;
  form.onsubmit = (event) => {
    event.preventDefault();
    reveal(1);
  };
  form.querySelector<HTMLButtonElement>('.previous-match')!.onclick = () =>
    reveal(-1);
  form.onkeydown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close.click();
    } else if (event.key === 'Enter' && event.shiftKey) {
      event.preventDefault();
      reveal(-1);
    }
  };
}

document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey)
    return;
  const chat = document.querySelector<HTMLElement>('#view .chatting');
  if (!chat || document.querySelector('dialog[open]')) return;
  const key = event.key.toLowerCase();
  if (key === 'f') {
    event.preventDefault();
    chat.querySelector<HTMLButtonElement>('.find-chat')!.click();
  } else if (key === 'a') {
    const field = document.activeElement;
    if (
      field instanceof HTMLInputElement ||
      (field instanceof HTMLTextAreaElement && field.value)
    )
      return;
    event.preventDefault();
    if (field instanceof HTMLTextAreaElement) field.blur();
    window.getSelection()?.selectAllChildren(chat.querySelector('.messages')!);
  }
});
