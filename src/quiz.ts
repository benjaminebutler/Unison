import type { Quiz, QuizQuestion } from './chat-types';

/** Questions in a quiz when the user doesn't say how many they want. */
export const usualQuestions = 4;
const mostQuestions = 50;
export const letter = (index: number) => String.fromCharCode(65 + index);

export const quizTool = {
  type: 'function',
  function: {
    name: 'create_quiz',
    description:
      'Open an interactive multiple-choice quiz beside the chat. Use it whenever the user wants to be quizzed or tested, or asks for a quiz or practice questions.',
    parameters: {
      type: 'object',
      required: ['title', 'questions'],
      properties: {
        title: { type: 'string', description: 'The topic, in a few words.' },
        questions: {
          type: 'array',
          description: `${usualQuestions} questions, unless the user asks for another number.`,
          items: {
            type: 'object',
            required: ['question', 'options', 'answer', 'explanation', 'hint'],
            properties: {
              question: { type: 'string' },
              options: {
                type: 'array',
                items: { type: 'string' },
                description:
                  '4 different, believable options without letters in front. Exactly one is right.',
              },
              answer: {
                type: 'string',
                description: 'The right option, copied exactly.',
              },
              explanation: {
                type: 'string',
                description:
                  'One or two sentences on why it is right. Never mention options by letter.',
              },
              hint: {
                type: 'string',
                description: 'A nudge that does not give the answer away.',
              },
            },
          },
        },
      },
    },
  },
};
/** For models that can't call tools; quizFromText reads it back. */
export const quizLayout = `The user wants a quiz. Reply with only the quiz, in exactly this layout. Unison turns it into an interactive quiz. Write ${usualQuestions} questions unless the user asks for another number, each with 4 options of which exactly one is right.

# Topic of the quiz

1. The question
A) First option
B) Second option
C) Third option
D) Fourth option
Answer: B
Hint: A nudge that does not give the answer away
Explanation: One or two sentences on why it is right`;

const quizWords =
  '(quiz(zes)?|multiple[- ]choice|(practi[cs]e|mock) (test|exam|questions?)|test questions?)';
/** Programming a quiz is a coding task, not a quiz to take. */
const quizProgram =
  /\bquiz(zes)? (app|game|website|site|page|program|script|bot|generator|component)|\b(in|using|with) (python|javascript|typescript|html|react|java|c#|c\+\+)(?!\w)/i;
/** Whether a message asks to be quizzed, not just mentions a quiz. */
export function wantsQuiz(message: string) {
  if (/\b(quiz|test) (me|us|my knowledge)\b/i.test(message)) return true;
  return (
    !quizProgram.test(message) &&
    new RegExp(
      `\\b(make|create|give|generate|write|build|start|do|want|need|prepare|try)\\b[^.?!\\n]{0,80}\\b${quizWords}\\b`,
      'i',
    ).test(message)
  );
}

const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number'
    ? String(value).trim()
    : '';
const bare = (option: string) => option.replace(/^\(?[A-Ha-h][).:]\s+/, '');
const same = (a: string, b: string) =>
  bare(a).toLowerCase() === bare(b).toLowerCase();
/** Options that only make sense in the order they were written. */
const ordered =
  /\b([Aa]ll|[Nn]one|[Bb]oth|[Nn]either|[Tt]wo|[Aa]ny) of (the|these)\b|\b([Oo]ption|[Cc]hoice|[Aa]nswer)s? \(?[A-H]\b|\b([Bb]oth|[Nn]either) [A-H]\b|\b[A-H] and [A-H]\b/;

/** Models tend to put the right answer in the same place, so mix them up. */
function shuffle(question: QuizQuestion): QuizQuestion {
  const { options, explanation, hint } = question;
  if (ordered.test([...options, explanation, hint].join('\n'))) return question;
  const right = options[question.answer];
  const mixed = [...options];
  for (let i = mixed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
  }
  return { ...question, options: mixed, answer: mixed.indexOf(right) };
}

function readQuestion(value: unknown): QuizQuestion | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const list = raw.options ?? raw.choices;
  const written = (
    Array.isArray(list)
      ? list
      : list && typeof list === 'object'
        ? Object.values(list)
        : []
  )
    .map((option) =>
      text(
        option && typeof option === 'object'
          ? ((option as Record<string, unknown>).text ??
              (option as Record<string, unknown>).option)
          : option,
      ),
    )
    .filter(Boolean);
  const question = text(raw.question);
  // Letters are only labels when every option has one.
  const labelled = written.every((option) => bare(option) !== option);
  const options = labelled ? written.map(bare) : written;
  if (!question || options.length < 2 || options.length > 8) return undefined;
  if (new Set(options.map((o) => o.toLowerCase())).size < options.length)
    return undefined;
  const given = text(raw.answer ?? raw.correct ?? raw.correct_answer);
  let answer = options.findIndex(
    (option) => option.toLowerCase() === given.toLowerCase(),
  );
  if (answer < 0) answer = options.findIndex((option) => same(option, given));
  if (answer < 0) {
    const label = /^(?:option\s*)?\(?([A-H])(?:[).:\s]|$)/i.exec(given)?.[1];
    if (label) answer = label.toUpperCase().charCodeAt(0) - 65;
    else if (/^\d$/.test(given)) answer = Number(given);
  }
  if (answer < 0 || answer >= options.length) return undefined;
  return shuffle({
    question,
    options,
    answer,
    hint: text(raw.hint),
    explanation: text(raw.explanation),
  });
}

/** Read what a model passed to create_quiz. Errors tell it what to repair. */
export function readQuiz(args: Record<string, unknown>): Quiz {
  let list = args.questions;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      throw new Error('"questions" must be a list, not text.');
    }
  }
  if (!Array.isArray(list) || !list.length)
    throw new Error('"questions" must be a list with at least one question.');
  const questions = list.slice(0, mostQuestions).flatMap((item) => {
    const question = readQuestion(item);
    return question ? [question] : [];
  });
  // A few bad ones can be left out; mostly bad ones should be written again.
  if (questions.length < Math.min(list.length, mostQuestions) / 2)
    throw new Error(
      'Every question needs "question", 4 different "options", and an "answer" copied exactly from the options.',
    );
  return {
    title: text(args.title).slice(0, 120) || 'Quiz',
    questions,
    answers: questions.map(() => null),
  };
}

/** Read a quiz that was written out as text or JSON. */
export function quizFromText(content: string): Quiz | undefined {
  const start = content.indexOf('{');
  if (start >= 0 && /"questions"\s*:/.test(content))
    try {
      return readQuiz(
        JSON.parse(content.slice(start, content.lastIndexOf('}') + 1)),
      );
    } catch {}
  let title = '';
  const questions: Record<string, string | string[]>[] = [];
  let current: Record<string, string | string[]> | undefined;
  let last = '';
  for (const raw of content.split('\n')) {
    const line = raw.replace(/\*\*|__/g, '').trim();
    if (!line) continue;
    const option = /^(?:[-*]\s*)?\(?([A-H])[).:]\s+(.+)$/.exec(line);
    const field =
      /^(?:[-*]\s*)?(correct answer|answer|hint|explanation)\s*:\s*(.*)$/i.exec(
        line,
      );
    const numbered =
      /^(?:#+\s*)?(?:question\s*)?\d+\s*[.):]\s*(.*)$/i.exec(line) ??
      /^(?:#+\s*)?question\s*\d+\s*()$/i.exec(line);
    if (numbered) {
      current = { question: numbered[1], options: [] };
      questions.push(current);
      last = 'question';
    } else if (current && field) {
      last = field[1].toLowerCase().replace('correct ', '');
      current[last] = field[2];
    } else if (current && option) {
      (current.options as string[]).push(option[2]);
      last = '';
    } else if (current && last) current[last] = `${current[last]}\n${line}`;
    else if (!current && /^#+\s/.test(line)) title = line.replace(/^#+\s*/, '');
  }
  if (!questions.length) return undefined;
  try {
    return readQuiz({ title, questions });
  } catch {
    return undefined;
  }
}

/** The quiz as text, for other models, copies and saved files. */
export function describeQuiz({ title, questions, answers }: Quiz) {
  return [
    `### Quiz: ${title}`,
    ...questions.map((item, index) => {
      const chosen = answers[index];
      return [
        `**${index + 1}. ${item.question}**`,
        item.options.map((option, i) => `- ${letter(i)}) ${option}`).join('\n'),
        `Answer: ${letter(item.answer)}) ${item.options[item.answer]}` +
          (chosen === null || chosen === undefined
            ? ''
            : chosen === item.answer
              ? ' (the user got this right)'
              : ` (the user chose ${letter(chosen)})`),
        item.explanation,
      ]
        .filter(Boolean)
        .join('\n\n');
    }),
  ].join('\n\n');
}
/** How the user is doing, told to the model with the next message. */
export function quizResult({ questions, answers }: Quiz) {
  const done = answers.filter((answer) => answer !== null).length;
  if (!done) return 'The quiz is open. The user has not answered yet.';
  return (
    `The user answered ${done} of ${questions.length}: ` +
    questions
      .flatMap((item, index) => {
        const chosen = answers[index];
        return chosen === null
          ? []
          : [
              `${index + 1} ${chosen === item.answer ? 'right' : `wrong (chose “${item.options[chosen]}”)`}`,
            ];
      })
      .join(', ')
  );
}
