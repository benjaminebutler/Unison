import { formDialog } from './form-dialog';
import { button, icon, iconButton, row, toggle } from './models-page';
import { errorText } from './studio-data';
import type { Skill } from './chat-types';

type Confirm = (title: string, text: string, action: () => void) => void;

export function skillsPage(
  section: HTMLElement,
  heading: HTMLElement,
  confirmDelete: Confirm,
) {
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const about =
    'Instructions a model follows when a task matches. Each skill is a file on this PC.';
  status.textContent = about;
  const list = document.createElement('div');

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      status.textContent = about;
    } catch (error) {
      status.textContent = errorText(error);
    }
    // Show what is really saved, also after a failure.
    await load().catch((error) => {
      status.textContent = errorText(error);
    });
  }
  function edit(skill?: Skill) {
    formDialog({
      title: skill ? 'Edit skill' : 'New skill',
      confirm: 'Save',
      fields: [
        {
          label: 'Name',
          value: skill?.name,
          placeholder: 'Meeting notes',
        },
        {
          label: 'When to use it',
          value: skill?.description,
          placeholder: 'Turn rough notes into a summary with action items.',
          hint: 'The model reads this to decide whether the skill fits.',
        },
        {
          label: 'Instructions',
          value: skill?.instructions,
          kind: 'long',
          placeholder: 'What the model should do, step by step.',
        },
      ],
      save: async ([name, description, instructions]) => {
        await window.unisonChat.saveSkill(skill?.id, {
          name,
          description,
          instructions,
        });
        await load();
      },
    });
  }
  async function load() {
    const skills = await window.unisonChat.skills();
    list.replaceChildren(
      ...skills.map((skill) => {
        const actions = document.createElement('div');
        actions.className = 'row-actions';
        actions.append(
          iconButton('pencil', 'Edit ' + skill.name, () => edit(skill)),
          iconButton('trash-2', 'Delete ' + skill.name, () =>
            confirmDelete(
              'Delete skill?',
              'Move “' + skill.name + '” to the recycle bin?',
              () => void run(() => window.unisonChat.deleteSkill(skill.id)),
            ),
          ),
          toggle('Use ' + skill.name, skill.enabled, (enabled) =>
            run(() => window.unisonChat.enableSkill(skill.id, enabled)),
          ),
        );
        return row(skill.name, skill.description, actions);
      }),
    );
    if (!skills.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.append(
        'No skills yet',
        button('Create a skill', () => edit()),
      );
      list.append(empty);
    }
  }

  const create = button('New skill', () => edit());
  create.prepend(icon('plus'));
  const actions = document.createElement('div');
  actions.className = 'heading-actions';
  actions.append(
    create,
    button('Import', () => void run(() => window.unisonChat.importSkill())),
    iconButton(
      'folder',
      'Open the skills folder',
      () => void run(() => window.unisonChat.openSkills()),
    ),
  );
  const top = document.createElement('div');
  top.className = 'catalog-heading';
  top.append(heading, actions);
  section.classList.add('library');
  section.append(top, status, list);
  void run(async () => {});
}
