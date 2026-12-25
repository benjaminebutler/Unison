import fs from 'node:fs';
import path from 'node:path';
import { earlierInstructions, starters } from './starter-skills';
import type { Skill, SkillDraft } from './chat-types';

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

/** The skill a message asks for by name, as the “/” menu writes it. */
export function namedSkill(message: string, skills: Skill[]) {
  const name = /\b(?:use|using|with) the [“"]([^”"\n]+)[”"] skill/i
    .exec(message)?.[1]
    .toLowerCase();
  return name
    ? skills.find((skill) => skill.name.toLowerCase() === name)
    : undefined;
}
/** The one skill that clearly fits, for models that can't look skills up. */
export function relevantSkill(message: string, skills: Skill[]) {
  const words = (text: string) =>
    new Set(
      (text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])
        .filter(
          (word) =>
            !/^(such|with|that|this|from|make|into|what|have|your|user|about|help|some|text|using|write|give|need|want|please)$/.test(
              word,
            ),
        )
        // Match "emails" with "email" and "summary" with "summarize".
        .map((word) => word.replace(/s$/, '').slice(0, 6)),
    );
  const asked = words(message.slice(0, 400));
  let best: Skill | undefined;
  let most = 1;
  for (const skill of skills) {
    const name = words(skill.name);
    let score = 0;
    for (const word of words(skill.name + ' ' + skill.description))
      if (asked.has(word)) score += name.has(word) ? 2 : 1;
    if (score > most) [best, most] = [skill, score];
  }
  return best;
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
    this.addStarters(first);
  }
  /** Add starters that are new in this version, but never bring back a deleted one. */
  private addStarters(first: boolean) {
    const file = path.join(this.folder, 'starters.json');
    // Earlier versions kept no list, and came with the first two.
    let offered = first ? [] : starters.slice(0, 2).map(({ name }) => name);
    try {
      offered = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {}
    for (const skill of this.list()) {
      const starter = starters.find(({ name }) => name === skill.name);
      // Improve a starter only if the user never changed it.
      if (
        starter &&
        earlierInstructions[skill.name]?.includes(skill.instructions) &&
        skill.description === starter.description
      )
        this.save(skill.id, starter);
    }
    const known = new Set(offered);
    const fresh = starters.filter(({ name }) => !known.has(name));
    if (!fresh.length) return;
    const own = new Set(this.list().map(({ name }) => name.toLowerCase()));
    for (const starter of fresh)
      if (!own.has(starter.name.toLowerCase())) this.save(undefined, starter);
    fs.writeFileSync(file, JSON.stringify(starters.map(({ name }) => name)));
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
    // A new skill starts out on, even if a deleted one with its name was off.
    if (!id && this.disabled.has(target)) this.setEnabled(target, true);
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
