import './index.css';

const message = document.querySelector('textarea')!;
const send = document.querySelector<HTMLButtonElement>('.send')!;
const picker = document.querySelector<HTMLInputElement>('#files')!;
const attach = document.querySelector<HTMLButtonElement>('#attach')!;
const attachments = document.querySelector<HTMLUListElement>('#attachments')!;
const files = new Set<File>();
const compose = document.querySelector<HTMLElement>('.compose')!;
const chatBox = document.querySelector<HTMLElement>('.chat-box')!;
const messages = document.querySelector<HTMLElement>('.messages')!;
const models = document.querySelector<HTMLSelectElement>('.models')!;
const think = document.querySelector<HTMLSelectElement>('.think')!;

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
  bubble.append(draft);
  outgoing.append(bubble);
  appendMessageActions(
    outgoing,
    [...Array.from(files, (file) => file.name), draft]
      .filter(Boolean)
      .join('\n'),
  );

  const reply = document.createElement('article');
  reply.className = 'reply';
  const byline = document.createElement('small');
  const model = models.selectedIndex ? models.value : 'Unison';
  byline.textContent = [model, think.selectedIndex ? think.value : '', 'Demo']
    .filter(Boolean)
    .join(' · ');
  const answer = files.size
    ? 'I can see the file name in this demo. What would you like to do with it?'
    : demoReplies[turn % demoReplies.length];
  reply.hidden = true;
  messages.append(outgoing, reply);
  message.value = '';
  files.clear();
  attachments.replaceChildren();
  updateDraft();
  if (firstSend) startChat();
  message.focus({ preventScroll: true });
  messages.scrollTop = messages.scrollHeight;
  window.setTimeout(() => {
    const atBottom =
      messages.scrollHeight - messages.clientHeight - messages.scrollTop < 24;
    reply.append(byline, answer);
    appendMessageActions(reply, answer);
    reply.hidden = false;
    if (atBottom) messages.scrollTop = messages.scrollHeight;
  }, 650);
}

function addAttachment(file: File) {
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
    item.remove();
    updateDraft();
    attach.focus();
  });
  item.append(name, remove);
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
  Array.from(picker.files ?? []).forEach(addAttachment);
  picker.value = '';
  updateDraft();
  message.focus();
});
updateDraft();
