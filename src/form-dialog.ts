import { errorText } from './studio-data';

type Field = {
  label: string;
  value?: string;
  hint?: string;
  placeholder?: string;
  kind?: 'text' | 'password' | 'long';
  optional?: boolean;
  /** Called while typing, for example to understand a pasted value. */
  changed?: (value: string) => void;
};

/** A small form in a dialog. It stays open and explains when saving fails. */
export function formDialog(options: {
  title: string;
  note?: string;
  confirm: string;
  fields: Field[];
  save: (values: string[]) => Promise<void>;
}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'form-dialog';
  // The close event can be late while the window is hidden.
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  const form = document.createElement('form');
  const title = document.createElement('h2');
  title.textContent = options.title;
  form.append(title);
  if (options.note) {
    const note = document.createElement('p');
    note.textContent = options.note;
    form.append(note);
  }
  const inputs = options.fields.map((field) => {
    const label = document.createElement('label');
    const name = document.createElement('span');
    name.textContent = field.label;
    const long = field.kind === 'long';
    const input = document.createElement(long ? 'textarea' : 'input');
    if (input instanceof HTMLInputElement) input.type = field.kind ?? 'text';
    input.value = field.value ?? '';
    input.placeholder = field.placeholder ?? '';
    input.required = !field.optional;
    input.spellcheck = long;
    input.oninput = () => field.changed?.(input.value);
    label.append(name, input);
    if (field.hint) {
      const hint = document.createElement('small');
      hint.textContent = field.hint;
      label.append(hint);
    }
    form.append(label);
    return input;
  });
  const problem = document.createElement('p');
  problem.className = 'problem';
  problem.setAttribute('role', 'alert');
  const footer = document.createElement('footer');
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Cancel';
  cancel.onclick = close;
  const confirm = document.createElement('button');
  confirm.value = 'confirm';
  confirm.textContent = options.confirm;
  footer.append(cancel, confirm);
  form.append(problem, footer);
  form.onsubmit = async (event) => {
    event.preventDefault();
    confirm.disabled = true;
    try {
      await options.save(inputs.map((input) => input.value));
      close();
    } catch (error) {
      problem.textContent = errorText(error);
    } finally {
      confirm.disabled = false;
    }
  };
  dialog.onclose = () => dialog.remove();
  dialog.append(form);
  document.body.append(dialog);
  dialog.showModal();
  return inputs;
}
