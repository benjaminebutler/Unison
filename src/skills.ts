import fs from 'node:fs';
import path from 'node:path';
import type { Skill, SkillDraft } from './chat-types';

// Written once on first launch. They are ordinary files the user can change.
const starters: (SkillDraft & { enabled: boolean })[] = [
  {
    name: 'Code review',
    description:
      'Review code or a diff for bugs, security problems and unclear parts.',
    enabled: true,
    instructions: `Review the code the user shares.

1. Work out what the code is meant to do. If that is unclear, say what you assumed.
2. Look for problems in this order: wrong results, crashes and unhandled errors, security, data loss, concurrency, performance, readability.
3. Report only problems you can explain. For each one give the location, what goes wrong with a concrete input, and a corrected snippet.
4. Order findings from most to least serious. Label guesses as guesses.
5. If the code is sound, say so plainly instead of inventing issues.

Keep style remarks to one short list at the end, and leave them out if a formatter would handle them.`,
  },
  {
    name: 'Writing assistance',
    description:
      'Edit or draft writing such as emails, posts, essays and documentation.',
    enabled: true,
    instructions: `Help the user write clearly in their own voice.

When editing:
- Keep the meaning, tone and level of formality. Do not add claims or facts.
- Put the main point first, prefer short sentences and plain words, and cut repetition.
- Return the edited text first, ready to paste. Then list the most important changes in one or two lines.

When drafting:
- If the audience or purpose is missing and would change the result, ask one question. Otherwise state your assumption and write the draft.
- Mark any detail the user must fill in with [brackets].

Avoid filler openings, clichés and exaggerated praise.`,
  },
];

function unquote(value: string) {
  const text = value.trim();
  if (/^".*"$/s.test(text)) {
    try {
      return String(JSON.parse(text));
    } catch {}
  }
  return text.replace(/^'(.*)'$/s, '$1');
}
/** Read a SKILL.md file: a short header, then the instructions. */
export function parseSkill(source: string): SkillDraft {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  const fields: Record<string, string> = {};
  let field = '';
  for (const line of match?.[1].split('\n') ?? []) {
    const pair = /^([\w-]+):\s*(.*)$/.exec(line);
    if (pair) {
      field = pair[1].toLowerCase();
      fields[field] = /^[>|][+-]?$/.test(pair[2]) ? '' : pair[2];
    } else if (field && /^\s+\S/.test(line))
      fields[field] = (fields[field] + ' ' + line.trim()).trim();
  }
  return {
    name: unquote(fields.name ?? ''),
    description: unquote(fields.description ?? ''),
    instructions: (match ? match[2] : text).trim(),
  };
}

export class Skills {
  private stateFile: string;
  private disabled: Set<string>;
  constructor(readonly folder: string) {
    this.stateFile = path.join(folder, 'disabled.json');
    const first = !fs.existsSync(folder);
    fs.mkdirSync(folder, { recursive: true });
    this.disabled = new Set();
    try {
      this.disabled = new Set(
        JSON.parse(fs.readFileSync(this.stateFile, 'utf8')),
      );
    } catch {}
    if (first) for (const starter of starters) this.save(undefined, starter);
  }
  private file(id: string) {
    if (!/^[\p{L}\p{N}][\p{L}\p{N}-]*$/u.test(id))
      throw new Error('Unknown skill.');
    return path.join(this.folder, id, 'SKILL.md');
  }
  // Files are read each time, so edits made in another app apply right away.
  list(): Skill[] {
    return fs
      .readdirSync(this.folder, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap(({ name: id }) => {
        try {
          const skill = parseSkill(fs.readFileSync(this.file(id), 'utf8'));
          return [
            {
              ...skill,
              id,
              name: skill.name || id,
              enabled: !this.disabled.has(id),
            },
          ];
        } catch {
          return [];
        }
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  save(id: string | undefined, draft: SkillDraft) {
    const name = draft.name.replace(/\s+/g, ' ').trim().slice(0, 64);
    const description = draft.description
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1024);
    const instructions = draft.instructions.trim();
    if (!name || !description || !instructions)
      throw new Error('A skill needs a name, a description and instructions.');
    if (instructions.length > 100_000)
      throw new Error('These instructions are too long for a skill.');
    let target = id;
    if (!target) {
      const base =
        name
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, '-')
          .replace(/^-+|-+$/g, '') || 'skill';
      target = base;
      for (let n = 2; fs.existsSync(path.join(this.folder, target)); n++)
        target = base + '-' + n;
    }
    const file = this.file(target);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      `---\nname: ${JSON.stringify(name)}\ndescription: ${JSON.stringify(description)}\n---\n\n${instructions}\n`,
    );
  }
  setEnabled(id: string, enabled: boolean) {
    this.file(id);
    if (enabled) this.disabled.delete(id);
    else this.disabled.add(id);
    fs.writeFileSync(this.stateFile, JSON.stringify([...this.disabled]));
  }
  import(source: string) {
    const draft = parseSkill(source);
    if (!draft.name || !draft.description)
      throw new Error(
        'This file needs a name and description at the top to work as a skill.',
      );
    this.save(undefined, draft);
  }
  folderOf(id: string) {
    return path.dirname(this.file(id));
  }
}
