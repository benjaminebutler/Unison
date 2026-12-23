import { renderText } from './rich-text';
import { library, defaultProvider } from './studio-data';
import { populateChoices } from './choices';
import { attachChatTools, rememberMessage } from './chat-tools';

export function createChat(
  compose: HTMLElement,
  onFirstMessage: (title: string) => void,
) {
  const message = compose.querySelector('textarea')!;
  const send = compose.querySelector<HTMLButtonElement>('.send')!;
  const picker = compose.querySelector<HTMLInputElement>('#files')!;
  const attach = compose.querySelector<HTMLButtonElement>('#attach')!;
  const attachments = compose.querySelector<HTMLUListElement>('#attachments')!;
  const files = new Set<File>();

  const chatBox = compose.querySelector<HTMLElement>('.chat-box')!;
  const messages = compose.querySelector<HTMLElement>('.messages')!;
  attachChatTools(compose, messages);
  const menu = compose.querySelector<HTMLElement>('.picker')!;
  const trigger = compose.querySelector<HTMLButtonElement>('.model-trigger')!;
  const web = menu.querySelector<HTMLInputElement>('[role=switch]')!;
  const modelList = menu.querySelector('fieldset')!;
  let model = library()[0].name;
  let pastedCount = 0;
  const pasteText = new Map<File, string>();
  trigger.popoverTargetElement = menu;
  function refreshModels() {
    populateChoices(
      modelList,
      'model',
      library().map((entry) => entry.name),
      model,
      (value) => {
        model = value;
        trigger.querySelector('span')!.textContent = model;
      },
    );
  }
  menu.addEventListener('beforetoggle', (event) => {
    if ((event as ToggleEvent).newState === 'open') refreshModels();
  });
  new ResizeObserver(() => {
    compose.style.setProperty('--composer-height', chatBox.offsetHeight + 'px');
  }).observe(chatBox);

  function updateDraft() {
    send.disabled = !message.value.trim() && !files.size;
  }

  function startChat() {
    const heading = compose.querySelector('h1')!;
    const previousTop = chatBox.getBoundingClientRect().top;
    heading.style.top = heading.offsetTop + 'px';
    heading.style.position = 'absolute';
    heading.style.width = '100%';
    compose.classList.add('chatting');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      heading.remove();
      return;
    }

    const easing = getComputedStyle(compose)
      .getPropertyValue('--ease-out')
      .trim();
    const exit = heading.animate(
      [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-10px)' }],
      { duration: 150, easing, fill: 'forwards' },
    );
    exit.onfinish = () => heading.remove();

    const distance = previousTop - chatBox.getBoundingClientRect().top;
    chatBox.animate(
      [{ transform: 'translateY(' + distance + 'px)' }, { transform: 'none' }],
      { delay: 150, duration: 280, easing, fill: 'backwards' },
    );
  }

  const demoReplies = [
    'What would you like the first version to do?',
    'Let’s pick one small step. What would you like to try first?',
    'What would a good result look like for you?',
  ];

  const clockFormat = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

  function appendMessageActions(article: HTMLElement, text: string) {
    rememberMessage(article, text);
    const actions = document.createElement('footer');
    const time = document.createElement('time');
    const now = new Date();
    time.dateTime = now.toISOString();
    time.textContent = clockFormat.format(now);
    const copy = document.createElement('button');
    copy.className = 'copy';
    copy.setAttribute('aria-label', 'Copy message');
    copy.title = 'Copy message';
    const feedback = document.createElement('span');
    feedback.className = 'copy-feedback';
    feedback.setAttribute('role', 'status');
    let reset: number;
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text);
        copy.classList.add('copied');
        feedback.textContent = 'Copied';
      } catch {
        feedback.textContent = 'Couldn’t copy';
      }
      clearTimeout(reset);
      reset = window.setTimeout(() => {
        feedback.textContent = '';
        copy.classList.remove('copied');
      }, 1400);
    });
    actions.append(feedback, time, copy);
    article.append(actions);
  }

  function sendDraft() {
    if (send.disabled) return;
    const firstSend = !messages.childElementCount;
    const turn = messages.childElementCount / 2;
    const outgoing = document.createElement('article');
    outgoing.className = 'outgoing';
    outgoing.setAttribute('aria-label', 'You');
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    for (const file of files) {
      const label = document.createElement('small');
      label.textContent = file.name;
      bubble.append(label);
    }
    const draft = message.value.trim();
    renderText(bubble, draft);
    outgoing.append(bubble);
    appendMessageActions(
      outgoing,
      [...Array.from(files, (file) => pasteText.get(file) ?? file.name), draft]
        .filter(Boolean)
        .join('\n'),
    );

    const reply = document.createElement('article');
    reply.className = 'reply';
    const byline = document.createElement('small');
    const thinking = menu.querySelector<HTMLInputElement>(
      'input[name=thinking]:checked',
    )!.value;
    byline.textContent = [
      model,
      thinking,
      web.checked ? defaultProvider() : '',
      'Demo',
    ]
      .filter(Boolean)
      .join(' · ');
    const codeRequested =
      /\b(code|typescript|javascript|function|snippet)\b/i.test(draft) ||
      draft.includes('```');
    const answer = codeRequested
      ? 'Here is a small TypeScript example.\n\n```ts\nfunction greet(name: string) {\n  return "Hello, " + name;\n}\n```'
      : web.checked
        ? 'Web search is enabled for this demo. A connected provider would show its sources here.'
        : files.size
          ? 'I can see the file name in this demo. What would you like to do with it?'
          : demoReplies[turn % demoReplies.length];
    reply.hidden = true;
    messages.append(outgoing, reply);
    message.value = '';
    files.clear();
    pasteText.clear();
    attachments.replaceChildren();
    updateDraft();
    if (firstSend) {
      startChat();
      onFirstMessage(draft || bubble.textContent || 'Attachment');
    }
    message.focus({ preventScroll: true });
    messages.scrollTop = messages.scrollHeight;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      outgoing.animate(
        [
          { opacity: 0, transform: 'translateY(4px)' },
          { opacity: 1, transform: 'none' },
        ],
        {
          duration: 200,
          delay: firstSend ? 150 : 0,
          easing: 'ease-out',
          fill: 'backwards',
        },
      );
    }
    window.setTimeout(() => {
      const atBottom =
        messages.scrollHeight - messages.clientHeight - messages.scrollTop < 24;
      reply.append(byline);
      renderText(reply, answer);
      appendMessageActions(reply, answer);
      reply.hidden = false;
      if (atBottom) messages.scrollTop = messages.scrollHeight;
    }, 650);
  }

  function addAttachment(file: File, pasted?: string) {
    files.add(file);
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = file.name;
    name.title = file.name;
    const remove = document.createElement('button');
    remove.className = 'remove';
    remove.setAttribute('aria-label', 'Remove ' + file.name);
    remove.addEventListener('click', () => {
      files.delete(file);
      pasteText.delete(file);
      item.remove();
      updateDraft();
      attach.focus();
    });
    item.append(name);
    if (pasted !== undefined) {
      pasteText.set(file, pasted);
      const insert = document.createElement('button');
      insert.className = 'insert-text';
      insert.textContent = 'Insert as text';
      insert.onclick = () => {
        message.setRangeText(
          pasted,
          message.selectionStart,
          message.selectionEnd,
          'end',
        );
        files.delete(file);
        pasteText.delete(file);
        item.remove();
        updateDraft();
        message.focus();
      };
      item.append(insert);
    }
    item.append(remove);
    attachments.append(item);
  }

  message.addEventListener('input', updateDraft);
  send.addEventListener('click', sendDraft);
  message.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!event.repeat) sendDraft();
    }
  });
  attach.addEventListener('click', () => picker.click());
  picker.addEventListener('change', () => {
    Array.from(picker.files ?? []).forEach((file) => addAttachment(file));
    picker.value = '';
    updateDraft();
    message.focus();
  });
  updateDraft();

  message.addEventListener('paste', (event) => {
    const data = event.clipboardData;
    if (!data) return;
    if (data.files.length) {
      event.preventDefault();
      Array.from(data.files).forEach((file) => addAttachment(file));
    } else {
      const text = data.getData('text/plain');
      if (!text) return;
      event.preventDefault();
      addAttachment(
        new File([text], 'Pasted text ' + ++pastedCount + '.txt', {
          type: 'text/plain',
        }),
        text,
      );
      updateDraft();
    }
  });
}
