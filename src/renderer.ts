import { renderText, createTextRenderer } from './rich-text';
import {
  errorText,
  preferences,
  refreshLibrary,
  savePreferences,
} from './studio-data';
import type {
  Approval,
  Chat,
  ChatMessage,
  MadeFile,
  ModelInfo,
  Picture,
  Source,
  Step,
  StreamUpdate,
  ThinkingLevel,
} from './chat-types';
import { populateChoices } from './choices';
import { startDictation, type Dictation } from './dictation';
import { attachChatTools, chatMarkdown, rememberMessage } from './chat-tools';
import { handOff, handoffCard, openChat, type OpenChat } from './handoff';
import { largestFile, readFile, type Reading } from './read-file';
import { describeQuiz } from './quiz';
import { quizPanel } from './quiz-panel';
import { attachShortcuts } from './shortcuts';
import { fileCard, pictureFile, pictureGrid } from './viewer';
import { button, getOllama, icon, needsOllama } from './models-page';
import {
  chatTitle,
  modelLabel,
  splitAttachments,
  withoutCitations,
} from './text';

/** Shrink a picture to a size models can read, in a format they accept. */
async function readImage(file: File) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Could not open the image ' + file.name + '.');
  });
  const scale = Math.min(1, 1536 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.9);
}

export function createChat(
  compose: HTMLElement,
  saved: Chat,
  records: ChatMessage[],
  onMessage: (title: string) => void,
  draft?: OpenChat['draft'],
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
  const quizzes = quizPanel(compose, (text) => void ask(text), status);
  const meter = compose.querySelector<HTMLButtonElement>('.context-meter')!;
  meter.onclick = startHandoff;
  messages.addEventListener('click', (event) => {
    const target = (event.target as Element).closest<HTMLElement>(
      'a[href],[data-url]',
    );
    if (!target) return;
    event.preventDefault();
    void window.unisonChat.openLink(
      target.dataset.url ?? (target as HTMLAnchorElement).href,
    );
  });
  const menu = compose.querySelector<HTMLElement>('.picker')!;
  const trigger = compose.querySelector<HTMLButtonElement>('.model-trigger')!;
  const modelList = menu.querySelector('fieldset')!;
  const thinking = menu.querySelector<HTMLFieldSetElement>('.levels')!;
  const track = thinking.querySelector<HTMLElement>('.level-track')!;
  const noLevels = thinking.querySelector<HTMLElement>('.no-levels')!;
  const web = menu.querySelector<HTMLInputElement>('.web-row input')!;
  web.checked = preferences.web;
  web.onchange = () => savePreferences({ web: web.checked });
  const draftStatus = compose.querySelector<HTMLElement>('.draft-status')!;
  let model = saved.model;
  let level: ThinkingLevel = saved.thinking;
  let modelInfo: ModelInfo | undefined;
  let generating = false;
  let pastedCount = 0;
  /** What each attached document says; reading starts when it is added. */
  const readings = new Map<File, Promise<Reading>>();
  trigger.popoverTargetElement = menu;

  function openPage(name: string) {
    if (menu.matches(':popover-open')) menu.hidePopover();
    document.dispatchEvent(new CustomEvent('open-page', { detail: name }));
  }
  function status(text: string, find = '') {
    draftStatus.textContent = text;
    draftStatus.hidden = !text;
    if (find)
      draftStatus.append(
        ' ',
        button(find, () => openPage('find')),
      );
  }
  /** Several files can each have something to say. */
  function addStatus(text: string) {
    status([draftStatus.textContent, text].filter(Boolean).join(' '));
  }
  function persistChoice() {
    saved.model = model;
    saved.thinking = level;
    if (messages.childElementCount)
      void window.unisonChat
        .editChat(saved.id, { model, thinking: level })
        .catch((error) => status(errorText(error)));
  }
  function startHandoff() {
    if (generating) return status('Wait for the reply to finish first.');
    if (!thread.length)
      return status('Send a message first, so there is something to hand off.');
    handOff(saved, model).catch((error) => status(errorText(error)));
  }
  async function exportChat() {
    if (!messages.querySelector('article'))
      return status('Send a message first, so there is something to export.');
    try {
      const text = `# ${saved.title}\n\n${chatMarkdown(messages)}\n`;
      if (await window.unisonChat.saveText(saved.title, text))
        status('Chat exported.');
    } catch (error) {
      status(errorText(error));
    }
  }
  /** Show how full the model's context is once that starts to matter. */
  function showContext() {
    const context = thread.findLast((record) => record.context)?.context;
    const share = context ? Math.min(1, context.used / context.size) : 0;
    meter.hidden = share < 0.4;
    meter.classList.toggle('full', share >= 0.7);
    meter.textContent = Math.round(share * 100) + '% full';
    meter.title = meter.ariaLabel = context
      ? `This chat uses ${context.used.toLocaleString()} of the ${context.size.toLocaleString()} tokens the model reads at once. Older messages are condensed when it fills up. Click to hand off to a new chat.`
      : '';
  }
  // Show exactly the thinking modes this model offers, or say it has none.
  function renderLevels(info: ModelInfo) {
    track.replaceChildren(
      ...info.thinking.map(({ label: name }) => {
        const label = document.createElement('label');
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'thinking-' + saved.id;
        radio.value = name;
        radio.checked = name === level;
        const text = document.createElement('span');
        text.textContent = name;
        label.append(radio, text);
        return label;
      }),
    );
    track.style.setProperty('--count', String(info.thinking.length));
    track.hidden = info.thinking.length < 2;
    noLevels.hidden = !track.hidden;
    noLevels.textContent =
      info.thinking[0].value === false
        ? 'This model answers without a thinking step.'
        : 'This model always thinks the same way.';
    thinking.hidden = false;
    markLevel();
  }
  function markLevel() {
    const index = modelInfo?.thinking.findIndex((o) => o.label === level) ?? 0;
    track.style.setProperty('--index', String(Math.max(0, index)));
  }
  function byline(name: string, mode: ThinkingLevel) {
    const line = document.createElement('small');
    line.title = name;
    line.append(icon('bot'), modelLabel(name));
    if (mode && mode !== 'None') {
      const detail = document.createElement('span');
      detail.textContent = ' · ' + (mode === 'On' ? 'Thinking' : mode);
      line.append(detail);
    }
    return line;
  }
  // The arrow and title match the collapsible lists in the sidebar.
  function thoughtProcess(title: string) {
    const trace = document.createElement('details');
    trace.className = 'reasoning';
    const summary = document.createElement('summary');
    const label = document.createElement('span');
    label.textContent = title;
    summary.append(label, icon('chevron-down'));
    const text = document.createElement('div');
    trace.append(summary, text);
    return { trace, label, text };
  }
  function fileChip(name: string, text: string) {
    const chip = document.createElement('details');
    chip.className = 'file-chip';
    const summary = document.createElement('summary');
    const label = document.createElement('span');
    label.textContent = name;
    summary.append(icon('paperclip'), label, icon('chevron-down'));
    const body = document.createElement('div');
    body.textContent = text;
    chip.append(summary, body);
    return chip;
  }
  async function selectModel(name: string, chosen = false) {
    model = name;
    modelInfo = undefined;
    trigger.querySelector('span')!.textContent = name
      ? modelLabel(name)
      : 'Models';
    trigger.title = name;
    thinking.disabled = true;

    updateDraft();
    if (!name) {
      return;
    }
    try {
      const info = await window.unisonChat.modelInfo(name);
      if (model !== name) return;
      modelInfo = info;
      const offers = (mode?: string) =>
        info.thinking.some((option) => option.label === mode);
      const remembered = preferences.thinking[name];
      // An existing chat keeps its level; otherwise use the last one chosen
      // for this model, then the model's own default.
      if (chosen || !offers(level))
        level = offers(remembered) ? remembered : info.defaultThinking;
      renderLevels(info);
      thinking.disabled = false;
      if (chosen) savePreferences({ model: name });
      // The current reply still needs the GPU, so load the next model after it.
      if (chosen && !generating) void window.unisonChat.warmModel(name);
      persistChoice();
      status(
        generating && chosen
          ? modelLabel(name) +
              ' will answer your next message and gets the chat so far.'
          : '',
      );
    } catch (error) {
      if (model === name) {
        // Levels of the previous model would be misleading here.
        thinking.hidden = true;
        status(errorText(error));
      }
    }
    updateDraft();
  }
  async function refreshModels() {
    try {
      const entries = await refreshLibrary();
      const labels = entries.map((entry) => modelLabel(entry.name));
      populateChoices(
        modelList,
        'model-' + saved.id,
        entries.map((entry) => entry.name),
        model,
        (value) => void selectModel(value, true),
        // Keep the full name when two models would look the same.
        (value) => {
          const label = modelLabel(value);
          return labels.filter((other) => other === label).length > 1
            ? value
            : label;
        },
      );
      const old = modelList.querySelector('.model-empty');
      old?.remove();
      const next =
        [model, preferences.model].find((name) =>
          entries.some((entry) => entry.name === name),
        ) ??
        entries[0]?.name ??
        '';
      if (next !== model || !modelInfo) await selectModel(next);
      modelList.querySelectorAll<HTMLInputElement>('input').forEach((r) => {
        r.checked = r.value === model;
      });
      if (!entries.length) {
        const empty = document.createElement('p');
        empty.className = 'model-empty';
        empty.append(
          'No models installed yet.',
          button('Find a model', () => openPage('find')),
        );
        modelList.append(empty);
        status('Download a model to start chatting.', 'Find a model');
      }
    } catch (error) {
      modelInfo = undefined;
      modelList
        .querySelectorAll('label,.model-empty')
        .forEach((el) => el.remove());
      const empty = document.createElement('p');
      empty.className = 'model-empty';
      empty.append(errorText(error));
      if (needsOllama(error)) empty.append(getOllama());
      modelList.append(empty);
      status(errorText(error));
      if (needsOllama(error)) draftStatus.append(' ', getOllama());
      updateDraft();
    }
  }
  thinking.onchange = () => {
    const checked = thinking.querySelector<HTMLInputElement>('input:checked');
    if (checked) {
      level = checked.value;
      markLevel();
      savePreferences({
        thinking: { ...preferences.thinking, [model]: level },
      });
      persistChoice();
    }
  };
  menu.addEventListener('beforetoggle', (event) => {
    if ((event as ToggleEvent).newState === 'open') void refreshModels();
  });
  // Tracked while scrolling, because resizing moves the end away.
  let pinned = true;
  messages.addEventListener('scroll', () => (pinned = atBottom()), {
    passive: true,
  });
  new ResizeObserver(() => {
    // Keep the end of the conversation in view when the composer grows or a
    // quiz opens beside it.
    compose.style.setProperty('--composer-height', chatBox.offsetHeight + 'px');
    if (pinned) messages.scrollTop = messages.scrollHeight;
  }).observe(chatBox);

  function atBottom() {
    return (
      messages.scrollHeight - messages.clientHeight - messages.scrollTop < 80
    );
  }

  function updateDraft() {
    send.disabled =
      !generating && (!modelInfo || (!message.value.trim() && !files.size));
  }

  function startChat() {
    const heading = compose.querySelector('h1')!;
    const previousTop = chatBox.getBoundingClientRect().top;
    heading.style.top = heading.offsetTop + 'px';
    heading.style.position = 'absolute';
    heading.style.width = '100%';
    compose.classList.add('chatting');
    // Nothing to animate if another page was opened right after sending.
    if (
      !compose.isConnected ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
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

  const clockFormat = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

  function appendMessageActions(
    article: HTMLElement,
    text: string,
    createdAt: number,
    record: ChatMessage,
  ) {
    rememberMessage(
      article,
      [
        text,
        ...(record.pictures ?? []).map(
          (picture) =>
            `[${picture.title.replace(/[[\]]/g, '')}](${picture.page})`,
        ),
        ...(record.files ?? []).map((file) => 'File: ' + file.name),
        ...(record.quiz ? [describeQuiz({ ...record.quiz, answers: [] })] : []),
      ]
        .filter(Boolean)
        .join('\n\n'),
    );
    const actions = document.createElement('footer');
    const time = document.createElement('time');
    const now = new Date(createdAt);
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
    const reuse = button(
      '',
      () =>
        void (record.role === 'user' ? editMessage(record) : branch(record)),
    );
    reuse.className = 'retry reuse';
    reuse.title = reuse.ariaLabel =
      record.role === 'user'
        ? 'Edit in a new chat (this one is kept)'
        : 'Branch into a new chat from here';
    reuse.append(icon(record.role === 'user' ? 'pencil' : 'git-branch'));
    actions.append(reuse);
    if (record.role === 'assistant') {
      if (text.trim()) {
        const keep = button('', () => {
          const { quiz } = record;
          window.unisonChat
            .saveText(
              quiz?.title ||
                /^#+\s+(.+)$/m.exec(text)?.[1].replace(/[*_`]/g, '') ||
                saved.title,
              quiz ? describeQuiz(quizzes.current(record.id, quiz)) : text,
            )
            .then(
              (done) => {
                if (done) status('Reply saved.');
              },
              (error) => status(errorText(error)),
            );
        });
        keep.className = 'retry reuse';
        keep.title = keep.ariaLabel =
          'Save as PDF, Word, Excel or another file';
        keep.append(icon('download'));
        actions.append(keep);
      }
      const again = button('', () => void retry(article));
      again.className = 'retry';
      again.title = again.ariaLabel = 'Try again with the selected model';
      again.append(icon('refresh-cw'));
      actions.append(again);
      if (record.speed) {
        const speed = document.createElement('span');
        speed.textContent = Math.round(record.speed) + ' tokens/s';
        actions.append(speed);
      }
    }
    article.append(actions);
  }

  async function branch(record?: ChatMessage, draft?: OpenChat['draft']) {
    try {
      openChat({
        chat: await window.unisonChat.branchChat(saved.id, record?.id ?? ''),
        draft,
      });
    } catch (error) {
      status(errorText(error));
    }
  }
  /** Rewrite a message in a copy of the chat, so nothing is lost. */
  async function editMessage(record: ChatMessage) {
    const draft = { content: record.content, images: record.images };
    const before = thread[thread.indexOf(record) - 1];
    if (before || saved.handoff) await branch(before, draft);
    else openChat({ model, thinking: level, draft });
  }

  // Show the sources the answer cites, or the top few if it cites none.
  function renderSources(sources: Source[], content: string) {
    const cited = new Set(
      [...content.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)].flatMap((match) =>
        match[1].split(',').map(Number),
      ),
    );
    const any = sources.some((_, index) => cited.has(index + 1));
    const hosts = sources.map((source) =>
      new URL(source.url).hostname.replace(/^www\./, ''),
    );
    const shown = (index: number) => (any ? cited.has(index + 1) : index < 5);
    const list = document.createElement('div');
    list.className = 'sources';
    list.setAttribute('role', 'group');
    list.ariaLabel = 'Sources';
    let position = 0;
    sources.forEach((source, index) => {
      if (!shown(index)) return;
      const link = document.createElement('button');
      link.title = source.title + '\n' + source.url;
      link.dataset.url = source.url;
      const number = document.createElement('b');
      number.textContent = String(++position);
      const text = document.createElement('span');
      // Use titles to tell apart several pages from one site.
      const repeated = hosts.some(
        (host, other) =>
          other !== index && shown(other) && host === hosts[index],
      );
      text.textContent = (repeated && source.title) || hosts[index];
      link.append(number, text);
      list.append(link);
    });
    return list;
  }

  const stepIcons = {
    search: 'globe',
    picture: 'image',
    file: 'file-text',
    quiz: 'graduation-cap',
    skill: 'blocks',
    tool: 'wrench',
    note: 'plug',
  };
  function renderSteps(list: HTMLElement, steps: Step[]) {
    list.replaceChildren(
      ...steps.map((step) => {
        const line = document.createElement('div');
        line.classList.toggle('failed', step.failed);
        const text = document.createElement('span');
        text.textContent = text.title = step.label;
        line.append(icon(stepIcons[step.kind]), text);
        return line;
      }),
    );
  }
  function stepList(steps: Step[] = []) {
    const list = document.createElement('div');
    list.className = 'steps';
    renderSteps(list, steps);
    return list;
  }
  function fileCards(made: MadeFile[]) {
    const list = document.createElement('div');
    list.className = 'made-files';
    list.append(...made.map((file) => fileCard(file, status)));
    return list;
  }
  function approvalCard(approval: Approval) {
    const card = document.createElement('div');
    card.className = 'approval';
    card.setAttribute('role', 'group');
    card.ariaLabel = 'Tool approval';
    const title = document.createElement('strong');
    title.textContent =
      'Allow ' + approval.server + ' to use ' + approval.tool + '?';
    const input = document.createElement('pre');
    input.textContent = approval.input;
    const actions = document.createElement('div');
    actions.className = 'row-actions';
    const answer = (text: string, value: 'once' | 'always' | 'deny') =>
      button(text, () => {
        actions.querySelectorAll('button').forEach((b) => (b.disabled = true));
        void window.unisonChat.answerApproval(approval.id, value);
      });
    actions.append(
      answer('Allow once', 'once'),
      answer('Always allow', 'always'),
      answer('Decline', 'deny'),
    );
    card.append(title, input, actions);
    return card;
  }

  function renderMessage(record: ChatMessage) {
    const article = document.createElement('article');
    article.className = record.role === 'user' ? 'outgoing' : 'reply';
    if (record.role === 'user') {
      article.ariaLabel = 'You';
      const { text, files } = splitAttachments(record.content);
      article.append(...files.map((file) => fileChip(file.name, file.text)));
      if (record.images.length)
        article.append(
          pictureGrid(
            record.images.map((source) => ({
              title: 'Attached image',
              page: '',
              source,
            })),
            attachPicture,
          ),
        );
      if (text.trim()) {
        const bubble = document.createElement('div');
        bubble.className = 'bubble';
        bubble.textContent = text;
        article.append(bubble);
      }
    } else {
      article.append(byline(record.model, record.thinking));
      if (record.reasoning.trim()) {
        const { trace, text } = thoughtProcess('Thought process');
        text.textContent = record.reasoning.trim();
        article.append(trace);
      }
      if (record.steps.length) article.append(stepList(record.steps));
      if (record.pictures?.length)
        article.append(pictureGrid(record.pictures, attachPicture));
      const body = document.createElement('div');
      body.className = 'answer';
      renderText(body, record.content, record.sources.length);
      article.append(body);
      if (record.files?.length) article.append(fileCards(record.files));
      if (record.quiz) article.append(quizzes.card(record.id, record.quiz));
      if (record.sources.length)
        article.append(renderSources(record.sources, record.content));
      if (record.status !== 'complete') {
        const state = document.createElement('p');
        state.className = 'reply-status';
        state.textContent = record.error || 'Response stopped';
        article.append(state);
      }
    }
    appendMessageActions(
      article,
      withoutCitations(record.content, record.sources.length),
      record.createdAt,
      record,
    );
    return article;
  }
  // The messages shown, so a reply can be tried again.
  const thread = [...records];
  function switchNote(name: string) {
    const note = document.createElement('p');
    note.className = 'switch-note';
    const text = document.createElement('span');
    text.append(icon('arrow-left-right'), 'Switched to ' + modelLabel(name));
    note.append(text);
    return note;
  }
  if (saved.handoff) messages.append(handoffCard(saved.handoff));
  records.forEach((record, index) => {
    if (
      record.role === 'user' &&
      index &&
      records[index - 1].model !== record.model
    )
      messages.append(switchNote(record.model));
    messages.append(renderMessage(record));
  });
  showContext();
  if (records.length || saved.handoff) {
    compose.classList.add('chatting');
    compose.querySelector('h1')?.remove();
  }
  let activeReply:
    | { id: string; update: (update: StreamUpdate) => void }
    | undefined;
  const unsubscribe = window.unisonChat.onStream((update) => {
    if (activeReply?.id === update.id) activeReply.update(update);
  });

  const { placeholder } = message;
  const mic = compose.querySelector<HTMLButtonElement>('.mic')!;
  let dictation: Promise<Dictation> | undefined;
  function insertSpeech(text: string) {
    const start = message.selectionStart;
    const before = message.value.slice(0, start);
    const after = message.value.slice(message.selectionEnd);
    message.setRangeText(
      (/\S$/.test(before) ? ' ' : '') + text + (/^\S/.test(after) ? ' ' : ''),
      start,
      message.selectionEnd,
      'end',
    );
    message.dispatchEvent(new Event('input'));
  }
  function showDictation(on: boolean) {
    mic.ariaPressed = String(on);
    mic.title = mic.ariaLabel = on ? 'Stop dictating' : 'Dictate';
    message.placeholder = on ? 'Listening…' : placeholder;
  }
  async function dictate() {
    status('');
    showDictation(true);
    message.focus();
    const session = (dictation = startDictation({
      text: insertSpeech,
      level: (level) => {
        mic.style.setProperty('--level', String(level));
        // Never keep listening after the chat is left.
        if (!compose.isConnected) void stopDictation();
      },
      failed: status,
    }));
    try {
      await session;
    } catch (error) {
      if (dictation === session) dictation = undefined;
      showDictation(false);
      status(errorText(error));
    }
  }
  let finishing: Promise<void> | undefined;
  function stopDictation() {
    const session = dictation;
    if (!session) return finishing;
    dictation = undefined;
    showDictation(false);
    mic.disabled = true;
    mic.ariaBusy = 'true';
    finishing = session
      .then((started) => started.stop())
      // A failed start has already been explained.
      .catch(() => {})
      .finally(() => {
        finishing = undefined;
        mic.disabled = false;
        mic.ariaBusy = 'false';
      });
    return finishing;
  }
  mic.onclick = () => void (dictation ? stopDictation() : dictate());

  function newMessage(content: string, images: string[]): ChatMessage {
    return {
      id: crypto.randomUUID(),
      role: 'user',
      content,
      reasoning: '',
      model,
      thinking: level,
      createdAt: Date.now(),
      status: 'complete',
      error: '',
      sources: [],
      steps: [],
      images,
    };
  }
  /** Send a message written by the app, such as from a quiz button. */
  async function ask(text: string) {
    if (generating) return status('Wait for the reply to finish first.');
    if (!modelInfo) return status('Choose a model first.');
    if (!(await respond(newMessage(text, []))) && !message.value) insert(text);
  }
  async function sendDraft() {
    if (generating) {
      await window.unisonChat.stop(saved.id);
      return;
    }
    // Include the words still being recognized.
    await stopDictation();
    if (send.disabled || !modelInfo) return;
    const draft = message.value;
    let content = draft.trim();
    let images: string[];
    generating = message.disabled = attach.disabled = send.disabled = true;
    try {
      const documents = await Promise.all(
        Array.from(files, async (file) => ({
          file,
          reading: await readings.get(file),
        })),
      );
      const pictures = documents.flatMap(
        ({ file, reading }) => reading?.images ?? [file],
      );
      if (pictures.length && !modelInfo.vision) {
        await suggestVision();
        return;
      }
      images = await Promise.all(pictures.map(readImage));
      const texts = documents.flatMap(({ file, reading }) =>
        reading
          ? // The name needs an ending to be recognized as an attachment.
            `Attachment: ${/\.\w+$/.test(file.name) ? file.name : file.name + '.txt'}\n${reading.text}`
          : [],
      );
      content = [content, ...texts].filter(Boolean).join('\n\n');
    } catch (error) {
      status(errorText(error));
      return;
    } finally {
      generating = message.disabled = attach.disabled = false;
      updateDraft();
    }
    const user = newMessage(content, images);
    // The draft is now in the conversation; keep it only in case sending fails.
    const sent = {
      files: [...files],
      readings: [...readings],
      chips: [...attachments.children],
    };
    message.value = '';
    files.clear();
    readings.clear();
    attachments.replaceChildren();
    if (await respond(user)) return;
    message.value = [draft, message.value].filter(Boolean).join('\n\n');
    for (const file of sent.files) files.add(file);
    for (const [file, reading] of sent.readings) readings.set(file, reading);
    attachments.prepend(...sent.chips);
    updateDraft();
  }

  /** Explain that the model can't see, and offer an installed one that can. */
  async function suggestVision() {
    const blind = modelLabel(model) + ' can’t see images. ';
    for (const { name } of await refreshLibrary()) {
      const info = await window.unisonChat.modelInfo(name).catch(() => {});
      if (!info?.vision) continue;
      status(blind);
      draftStatus.append(
        button(
          'Switch to ' + modelLabel(name),
          () => void selectModel(name, true),
        ),
      );
      return;
    }
    status(blind + 'Download one that lists Images.', 'Find a model');
  }

  /** Answer the last message again, keeping the old reply if that fails. */
  async function retry(article: HTMLElement) {
    const user = thread.findLast((record) => record.role === 'user');
    const last = thread.at(-1);
    if (
      generating ||
      !modelInfo ||
      !user ||
      last?.role !== 'assistant' ||
      article !== messages.lastElementChild
    )
      return;
    await respond(user, { article, record: last });
  }

  /** Get a reply to a message. Returns false if it could not be sent. */
  async function respond(
    user: ChatMessage,
    old?: { article: HTMLElement; record: ChatMessage },
  ) {
    const { content } = user;
    const usedModel = model;
    const usedLevel = level;
    const firstSend = !messages.childElementCount;
    const previous = thread.at(-1)?.model;
    const outgoing = old ? undefined : renderMessage(user);
    const note =
      !old && previous && previous !== usedModel
        ? switchNote(usedModel)
        : undefined;
    const reply = document.createElement('article');
    reply.className = 'reply streaming';
    const state = document.createElement('div');
    state.className = 'activity';
    state.setAttribute('role', 'status');
    const stateText = document.createElement('span');
    const dots = document.createElement('i');
    dots.className = 'dots';
    dots.ariaHidden = 'true';
    dots.append(...[0, 1, 2].map(() => document.createElement('b')));
    let activityIcon = icon('globe');
    state.append(activityIcon, dots, stateText);
    const body = document.createElement('div');
    body.className = 'answer';
    const { trace, label, text: reasoning } = thoughtProcess('Thinking');
    trace.hidden = true;
    const stepsShown = stepList();
    const picturesShown = document.createElement('div');
    const filesShown = document.createElement('div');
    const quizShown = document.createElement('div');
    const decision = document.createElement('div');
    reply.append(
      byline(usedModel, usedLevel),
      trace,
      stepsShown,
      picturesShown,
      state,
      decision,
      body,
      filesShown,
      quizShown,
    );
    // Only touch what changed, so running animations aren't restarted.
    function showState(doing: string, thinkingNow: boolean, busy: boolean) {
      state.hidden = !doing && !busy;
      const name = doing.startsWith('Searching for pictures')
        ? 'image'
        : doing.startsWith('Searching')
          ? 'globe'
          : doing.startsWith('Making')
            ? 'file-text'
            : doing.startsWith('Writing')
              ? 'graduation-cap'
              : doing.startsWith('Using')
                ? 'wrench'
                : '';
      activityIcon.hidden = !name;
      if (name && !activityIcon.classList.contains('i-' + name)) {
        const next = icon(name);
        activityIcon.replaceWith(next);
        activityIcon = next;
      }
      dots.hidden = Boolean(name);
      stateText.className = doing ? 'shimmer' : 'unseen';
      const text = doing || 'Waiting for a reply';
      if (stateText.textContent !== text) stateText.textContent = text;
      label.classList.toggle('shimmer', thinkingNow);
      const title = thinkingNow ? 'Thinking' : 'Thought process';
      if (label.textContent !== title) label.textContent = title;
    }
    showState('', false, true);
    rememberMessage(reply, '');
    if (old) old.article.hidden = true;
    if (note) messages.append(note);
    if (outgoing) messages.append(outgoing);
    messages.append(reply);
    if (firstSend) startChat();
    generating = true;
    compose.classList.add('generating');
    send.classList.add('stopping');
    send.title = send.ariaLabel = 'Stop response';
    updateDraft();
    status('');
    message.focus();
    messages.scrollTop = messages.scrollHeight;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      outgoing?.animate(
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

    const assistantId = crypto.randomUUID();
    let frame = 0;
    let answer = '';
    let activity = '';
    let thought = '';
    let approval: Approval | undefined;
    let shownApproval = '';
    let sources: Source[] = [];
    let steps: Step[] = [];
    let shownSteps = 0;
    let pictures: Picture[] | undefined;
    let made: MadeFile[] | undefined;
    const thoughts = reasoning.appendChild(document.createTextNode(''));
    const drawAnswer = createTextRenderer(body, () => sources.length);
    function draw() {
      frame = 0;
      const follow = atBottom();
      if (thought) {
        trace.hidden = false;
        thoughts.appendData(thought);
        thought = '';
      }
      if (steps.length !== shownSteps) {
        shownSteps = steps.length;
        renderSteps(stepsShown, steps);
      }
      if (pictures) {
        picturesShown.replaceChildren(pictureGrid(pictures, attachPicture));
        pictures = undefined;
      }
      if (made) {
        filesShown.replaceChildren(fileCards(made));
        made = undefined;
      }
      if ((approval?.id ?? '') !== shownApproval) {
        shownApproval = approval?.id ?? '';
        decision.replaceChildren(...(approval ? [approvalCard(approval)] : []));
      }
      if (answer) {
        drawAnswer(answer);
        rememberMessage(reply, withoutCitations(answer, sources.length));
      }
      const thinkingNow = !answer && !activity && thoughts.length > 0;
      showState(activity, thinkingNow, !answer && !thinkingNow && !approval);
      if (follow) messages.scrollTop = messages.scrollHeight;
    }
    activeReply = {
      id: assistantId,
      update: (update) => {
        if (firstSend && !saved.title) {
          saved.title = chatTitle(content);
          onMessage(saved.title);
        }
        answer += update.content;
        thought += update.reasoning;
        ({ activity, approval, sources, steps } = update);
        pictures = update.pictures ?? pictures;
        made = update.files ?? made;
        if (update.quiz) {
          quizShown.replaceChildren(quizzes.card(assistantId, update.quiz));
          quizzes.open(assistantId);
        }
        frame ||= requestAnimationFrame(draw);
      },
    };
    try {
      const record = await window.unisonChat.generate({
        chatId: saved.id,
        userId: user.id,
        assistantId,
        content,
        images: user.images,
        model: usedModel,
        thinking: usedLevel,
        instructions: preferences.instructions,
        web: web.checked ? preferences.provider : undefined,
        replaces: old?.record.id,
      });
      cancelAnimationFrame(frame);
      const follow = atBottom();
      // Keep the thought process open if it was being read.
      const finished = renderMessage(record);
      const reading = finished.querySelector<HTMLDetailsElement>('.reasoning');
      if (reading) reading.open = trace.open;
      reply.replaceWith(finished);
      if (old) {
        old.article.remove();
        quizzes.forget(old.record.id);
        thread.pop();
      } else thread.push(user);
      thread.push(record);
      showContext();
      if (firstSend && !saved.title) onMessage(chatTitle(content));
      if (follow) messages.scrollTop = messages.scrollHeight;
      return true;
    } catch (error) {
      cancelAnimationFrame(frame);
      quizzes.forget(assistantId);
      note?.remove();
      outgoing?.remove();
      reply.remove();
      if (old) old.article.hidden = false;
      if (firstSend) {
        compose.classList.remove('chatting');
        if (!compose.querySelector('h1')) {
          const h = document.createElement('h1');
          h.textContent = 'What do you want to make?';
          compose.prepend(h);
        } else {
          const h = compose.querySelector('h1')!;
          h.getAnimations().forEach((animation) => animation.cancel());
          h.removeAttribute('style');
        }
      }
      status(errorText(error));
      return false;
    } finally {
      activeReply = undefined;
      generating = false;
      compose.classList.remove('generating');
      send.classList.remove('stopping');
      send.title = send.ariaLabel = 'Send message';
      updateDraft();
      if (model !== usedModel && model) {
        void window.unisonChat.warmModel(model);
        persistChoice();
      }
      if (
        compose.isConnected &&
        (document.activeElement === document.body || !document.activeElement)
      )
        message.focus({ preventScroll: true });
    }
  }

  // Drawings such as SVG are text, which models read better than a picture.
  const isImage = (file: File) =>
    file.type.startsWith('image/') && !file.type.includes('svg');
  function attachPicture(file: File) {
    addFiles([file]);
  }
  /** Add chosen files, explaining any that can't be used. */
  function addFiles(list: Iterable<File>) {
    const refused: string[] = [];
    for (const file of list) {
      if (file.size > largestFile)
        refused.push(file.name + ' is larger than 50 MB');
      else addAttachment(file);
    }
    status(refused.length ? refused.join('. ') + '.' : '');
    updateDraft();
    message.focus();
  }
  function addAttachment(file: File, pasted?: string) {
    files.add(file);
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = file.name;
    name.title = file.name;
    const drop = () => {
      files.delete(file);
      readings.delete(file);
      item.remove();
      updateDraft();
    };
    const remove = document.createElement('button');
    remove.className = 'remove';
    remove.setAttribute('aria-label', 'Remove ' + file.name);
    remove.addEventListener('click', () => {
      drop();
      attach.focus();
    });
    if (isImage(file)) {
      const preview = document.createElement('img');
      preview.alt = '';
      preview.src = URL.createObjectURL(file);
      preview.onload = () => URL.revokeObjectURL(preview.src);
      item.classList.add('picture');
      item.append(preview, name);
    } else {
      item.append(icon('paperclip'), name);
      const reading =
        pasted === undefined
          ? readFile(file)
          : Promise.resolve({ text: pasted, images: [], note: '' });
      readings.set(file, reading);
      item.ariaBusy = 'true';
      reading
        .then(
          ({ note }) => {
            if (note) addStatus(`${file.name}: ${note}.`);
          },
          (error) => {
            // Removed by hand while it was being read.
            if (!files.has(file)) return;
            drop();
            addStatus(`Couldn’t read ${file.name}: ${errorText(error)}.`);
          },
        )
        .finally(() => (item.ariaBusy = 'false'));
    }
    if (pasted !== undefined) {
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
        drop();
        message.focus();
      };
      item.append(insert);
    }
    item.append(remove);
    attachments.append(item);
  }

  function insert(text: string) {
    message.value = text;
    message.setSelectionRange(text.length, text.length);
    message.focus();
  }
  attachShortcuts(chatBox, message, async () => {
    const skills = await window.unisonChat.skills().catch(() => []);
    return [
      {
        name: 'Find a picture',
        detail: 'Search the web and show pictures here',
        icon: 'image',
        run: () => {
          web.checked = true;
          savePreferences({ web: true });
          insert('Find a picture of ');
        },
      },
      {
        name: 'Attach files',
        detail: 'PDF, Word, Excel, pictures, code and more',
        icon: 'paperclip',
        run: () => picker.click(),
      },
      {
        name: 'Make a file',
        detail: 'PDF, Word, Excel, PowerPoint, Markdown and more',
        icon: 'file-text',
        run: () => insert('Make a PDF about '),
      },
      {
        name: 'Quiz me',
        detail: 'Practice with questions, hints and a score',
        icon: 'graduation-cap',
        run: () => insert('Quiz me on '),
      },
      {
        name: 'Hand off',
        detail: 'Brief another model and continue in a new chat',
        icon: 'arrow-left-right',
        run: startHandoff,
      },
      {
        name: 'Export chat',
        detail: 'Save this chat as a PDF, Word, Markdown or web page',
        icon: 'download',
        run: () => void exportChat(),
      },
      ...skills
        .filter((skill) => skill.enabled)
        .map((skill) => ({
          name: skill.name,
          detail: skill.description,
          icon: 'blocks',
          run: () => insert(`Use the “${skill.name}” skill: `),
        })),
    ];
  });

  // Load the model while the message is being written, not after sending it.
  let warmed = '';
  let warmedAt = 0;
  message.addEventListener('input', () => {
    updateDraft();
    if (!modelInfo || generating) return;
    if (warmed !== model || Date.now() - warmedAt > 5 * 60_000) {
      warmed = model;
      warmedAt = Date.now();
      void window.unisonChat.warmModel(model);
    }
  });
  send.addEventListener('click', () => void sendDraft());
  message.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!event.repeat && !generating) void sendDraft();
    }
  });
  attach.addEventListener('click', () => picker.click());
  picker.addEventListener('change', () => {
    addFiles(Array.from(picker.files ?? []));
    picker.value = '';
  });
  updateDraft();

  message.addEventListener('paste', (event) => {
    const data = event.clipboardData;
    if (!data) return;
    if (data.files.length) {
      event.preventDefault();
      addFiles(data.files);
    } else {
      const text = data.getData('text/plain');
      // Short text belongs in the message; long text is easier to read as a file.
      if (text.length < 600 && text.split('\n').length < 8) return;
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
  let dragging = 0;
  const drag = (change: number) => {
    dragging = Math.max(0, dragging + change);
    chatBox.classList.toggle('dropping', dragging > 0);
  };
  compose.addEventListener('dragenter', (event) => {
    if (event.dataTransfer?.types.includes('Files')) drag(1);
  });
  compose.addEventListener('dragleave', (event) => {
    if (event.dataTransfer?.types.includes('Files')) drag(-1);
  });
  compose.addEventListener('drop', (event) => {
    event.preventDefault();
    drag(-dragging);
    if (event.dataTransfer?.files.length && !attach.disabled)
      addFiles(event.dataTransfer.files);
  });
  compose.addEventListener('chat-visible', () => {
    if (!modelInfo && !generating) void refreshModels();
  });
  if (draft) {
    const { text, files: texts } = splitAttachments(draft.content);
    message.value = text;
    for (const file of texts)
      addAttachment(
        new File([file.text], file.name, { type: 'text/plain' }),
        file.text,
      );
    draft.images.forEach(async (source, index) => {
      addAttachment(await pictureFile(source, 'Image ' + (index + 1)));
      updateDraft();
    });
  }
  updateDraft();
  return () => {
    unsubscribe();
    void stopDictation();
  };
}
