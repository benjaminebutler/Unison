import { renderText } from './rich-text';
import { button, icon } from './models-page';
import { errorText, preferences, refreshLibrary } from './studio-data';
import { modelLabel } from './text';
import type { Chat, Handoff } from './chat-types';

/** Ask the app to show a chat, which may be new. */
export type OpenChat = {
  /** A chat that is already saved. */
  chat?: Chat;
  /** What a new, unsaved chat should use. */
  model?: string;
  thinking?: string;
  /** Text and pictures to put in the message box. */
  draft?: { content: string; images: string[] };
};
export function openChat(detail: OpenChat) {
  document.dispatchEvent(new CustomEvent('open-chat', { detail }));
}

/** The brief a handed-off chat starts from. */
export function handoffCard({ title, model, brief }: Handoff) {
  const card = document.createElement('details');
  card.className = 'handoff';
  const summary = document.createElement('summary');
  const text = document.createElement('span');
  text.textContent = `Handed off from “${title}” · ${modelLabel(model)}`;
  summary.append(icon('arrow-left-right'), text, icon('chevron-down'));
  const body = document.createElement('div');
  body.className = 'answer';
  renderText(body, brief);
  card.append(summary, body);
  return card;
}

/** Let the current model write a brief, then start a chat with another one. */
export async function handOff(chat: Chat, current: string) {
  const models = (await refreshLibrary()).map((model) => model.name);
  if (!models.length) throw new Error('Download a model first.');
  const writer = models.includes(current) ? current : models[0];
  const dialog = document.createElement('dialog');
  dialog.className = 'form-dialog handoff-dialog';
  const form = document.createElement('form');
  const heading = document.createElement('h2');
  heading.textContent = 'Hand off this chat';
  const note = document.createElement('p');
  note.textContent = `${modelLabel(writer)} writes a brief, and a new chat starts from it with the model you choose. This chat stays as it is.`;

  const targetLabel = document.createElement('label');
  targetLabel.append('Continue with');
  const target = document.createElement('select');
  for (const name of models) target.add(new Option(modelLabel(name), name));
  target.value = models.find((name) => name !== current) ?? current;
  targetLabel.append(target);

  const briefLabel = document.createElement('label');
  briefLabel.append('Brief');
  const brief = document.createElement('textarea');
  brief.maxLength = 12_000;
  brief.required = true;
  const hint = document.createElement('small');
  hint.textContent =
    'You can edit this. Copy it to continue in another app instead.';
  briefLabel.append(brief, hint);

  const status = document.createElement('p');
  status.className = 'progress';
  status.setAttribute('role', 'status');
  const footer = document.createElement('footer');
  const again = button('Write again', () => void write());
  const copy = button('Copy brief', () => {
    navigator.clipboard.writeText(brief.value).then(
      () => (status.textContent = 'Brief copied'),
      () => (status.textContent = 'Couldn’t copy the brief'),
    );
  });
  const cancel = button('Cancel', () => dialog.close());
  for (const item of [again, copy, cancel]) item.type = 'button';
  const start = document.createElement('button');
  start.value = 'confirm';
  start.textContent = 'Start chat';
  footer.append(again, copy, cancel, start);
  form.append(heading, note, targetLabel, briefLabel, status, footer);
  dialog.append(form);

  let writing = false;
  const unsubscribe = window.unisonChat.onBrief(({ id, text }) => {
    if (id !== chat.id || !writing) return;
    brief.value = text;
    brief.scrollTop = brief.scrollHeight;
  });
  async function write() {
    writing = true;
    brief.readOnly = again.disabled = copy.disabled = start.disabled = true;
    brief.value = '';
    status.classList.remove('problem');
    status.classList.add('shimmer');
    status.textContent = 'Writing the brief…';
    try {
      brief.value = await window.unisonChat.writeBrief(chat.id, writer);
      status.textContent = '';
    } catch (error) {
      status.classList.add('problem');
      status.textContent = errorText(error);
    } finally {
      writing = false;
      status.classList.remove('shimmer');
      brief.readOnly = again.disabled = copy.disabled = start.disabled = false;
    }
  }
  form.onsubmit = async (event) => {
    event.preventDefault();
    start.disabled = true;
    try {
      const model = target.value;
      const info = await window.unisonChat.modelInfo(model);
      const remembered = preferences.thinking[model];
      const next = await window.unisonChat.startHandoff(
        chat.id,
        brief.value,
        model,
        info.thinking.some((option) => option.label === remembered)
          ? remembered
          : info.defaultThinking,
      );
      dialog.close();
      openChat({ chat: next });
      void window.unisonChat.warmModel(model);
    } catch (error) {
      status.classList.add('problem');
      status.textContent = errorText(error);
      start.disabled = false;
    }
  };
  dialog.onclose = () => {
    if (writing) void window.unisonChat.stopBrief(chat.id);
    unsubscribe();
    dialog.remove();
  };
  document.body.append(dialog);
  dialog.showModal();
  void write();
}
