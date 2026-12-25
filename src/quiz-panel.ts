import { button, icon, iconButton } from './models-page';
import { letter } from './quiz';
import { renderText } from './rich-text';
import { errorText } from './studio-data';
import type { Quiz } from './chat-types';

function element(tag: string, name: string, ...content: (Node | string)[]) {
  const node = document.createElement(tag);
  node.className = name;
  node.append(...content);
  return node;
}
const plural = (count: number, word: string) =>
  count + ' ' + word + (count === 1 ? '' : 's');

function score({ questions, answers }: Quiz) {
  const right = questions.filter((q, i) => answers[i] === q.answer).length;
  const skipped = answers.filter((answer) => answer === null).length;
  return { right, skipped, wrong: questions.length - right - skipped };
}

/** A quiz beside the chat, with one question at a time and a score at the end. */
export function quizPanel(
  compose: HTMLElement,
  ask: (text: string) => void,
  failed: (message: string) => void,
) {
  /** The live copy of each quiz in this chat, by the reply it belongs to. */
  const quizzes = new Map<string, Quiz>();
  const cards = new Map<string, HTMLElement>();
  let id = '';
  let quiz: Quiz;
  /** Equal to the number of questions while the results are shown. */
  let index = 0;
  const hinted = new Set<number>();

  const title = document.createElement('h2');
  const bar = element('div', 'quiz-bar');
  const body = element('div', 'quiz-body');
  const footer = document.createElement('footer');
  const panel = element(
    'aside',
    'quiz-panel',
    element(
      'header',
      '',
      icon('graduation-cap'),
      title,
      iconButton('x', 'Close quiz', () => close()),
    ),
    bar,
    body,
    footer,
  );
  panel.ariaLabel = 'Quiz';

  function send(text: string) {
    // In a small window the panel covers the chat.
    if (matchMedia('(max-width: 1000px)').matches) close();
    ask(text);
  }
  function describe(card: HTMLElement, quiz: Quiz) {
    const { right, skipped } = score(quiz);
    const total = quiz.questions.length;
    card.querySelector('small')!.textContent =
      skipped === total
        ? plural(total, 'question')
        : skipped
          ? `${total - skipped} of ${total} answered`
          : `Score ${right} of ${total}`;
  }
  function save() {
    describe(cards.get(id)!, quiz);
    window.unisonChat
      .answerQuiz(id, quiz.answers)
      .catch((error) => failed(errorText(error)));
  }
  function go(to: number) {
    index = to;
    draw();
    body.scrollTop = 0;
  }
  function choose(option: number) {
    if (quiz.answers[index] !== null) return;
    quiz.answers[index] = option;
    save();
    draw();
    // Enter then moves on to the next question.
    footer
      .querySelector<HTMLButtonElement>('.primary')!
      .focus({ preventScroll: true });
    body
      .querySelector('.quiz-feedback')!
      .scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function drawBar() {
    bar.replaceChildren(
      ...quiz.questions.map((question, i) => {
        const chosen = quiz.answers[i];
        const part = button('', () => go(i));
        part.className =
          chosen === null ? '' : chosen === question.answer ? 'right' : 'wrong';
        part.toggleAttribute('data-current', i === index);
        part.title = part.ariaLabel =
          `Question ${i + 1}` +
          (part.className
            ? part.className === 'right'
              ? ', right'
              : ', wrong'
            : '');
        return part;
      }),
    );
  }
  function drawQuestion() {
    const item = quiz.questions[index];
    const chosen = quiz.answers[index];
    const total = quiz.questions.length;
    const question = element('div', 'answer quiz-question');
    renderText(question, item.question);
    const options = element('div', 'quiz-options');
    options.setAttribute('role', 'group');
    options.ariaLabel = 'Answers';
    item.options.forEach((option, i) => {
      const pick = button('', () => choose(i));
      const text = element('span', '');
      // Show code in options as code, without letting them hold blocks.
      option.split(/`([^`]+)`/).forEach((part, n) => {
        if (n % 2) text.append(element('code', '', part));
        else text.append(part.replace(/\*\*/g, ''));
      });
      pick.append(element('b', '', letter(i)), text);
      if (chosen !== null) {
        pick.disabled = true;
        if (i === item.answer) {
          pick.className = 'right';
          pick.append(icon('check'));
        } else if (i === chosen) {
          pick.className = 'wrong';
          pick.append(icon('x'));
        }
      }
      options.append(pick);
    });
    body.replaceChildren(
      element('small', 'quiz-count', `Question ${index + 1} of ${total}`),
      question,
      options,
    );
    if (chosen !== null) {
      const right = chosen === item.answer;
      const feedback = element(
        'div',
        'quiz-feedback ' + (right ? 'right' : 'wrong'),
        element('strong', '', right ? 'That’s right!' : 'Not quite'),
      );
      feedback.setAttribute('role', 'status');
      const why = element('div', 'answer');
      renderText(
        why,
        item.explanation ||
          (right ? '' : `The right answer is ${item.options[item.answer]}.`),
      );
      feedback.append(why);
      body.append(feedback);
    } else if (item.hint && hinted.has(index)) {
      const hint = element('div', 'quiz-hint', icon('lightbulb'));
      const text = element('div', 'answer');
      renderText(text, item.hint);
      hint.append(text);
      hint.setAttribute('role', 'status');
      body.append(hint);
    }
    const last = index === total - 1;
    const next = button(
      last ? 'See results' : chosen === null ? 'Skip' : 'Next',
      () => go(index + 1),
    );
    next.className = chosen === null ? '' : 'primary';
    const back = button('Back', () => go(index - 1));
    back.disabled = !index;
    const hint = button('Hint', () => {
      hinted.add(index);
      draw();
    });
    hint.prepend(icon('lightbulb'));
    hint.className = 'quiz-hint-button';
    hint.hidden = !item.hint || chosen !== null || hinted.has(index);
    footer.replaceChildren(hint, element('span', ''), back, next);
  }
  function drawResults() {
    const { right, wrong, skipped } = score(quiz);
    const total = quiz.questions.length;
    const share = Math.round((right / total) * 100);
    const ring = element(
      'div',
      'quiz-ring',
      element('strong', '', share + '%'),
      element('small', '', `${right} of ${total}`),
    );
    ring.style.setProperty('--share', share + '%');
    const count = (name: string, value: number, kind: string) =>
      element(
        'div',
        kind,
        element('strong', '', String(value)),
        element('small', '', name),
      );
    const review = element('div', 'quiz-review');
    quiz.questions.forEach((item, i) => {
      const chosen = quiz.answers[i];
      const kind =
        chosen === null ? '' : chosen === item.answer ? 'right' : 'wrong';
      const line = button('', () => go(i));
      line.className = kind;
      line.title = item.question;
      line.append(
        kind
          ? icon(kind === 'right' ? 'check' : 'x')
          : element('i', 'quiz-dash'),
        element('span', '', item.question.replace(/[*`]/g, '')),
      );
      review.append(line);
    });
    body.replaceChildren(
      ring,
      element(
        'h3',
        '',
        skipped === total
          ? 'Nothing answered yet'
          : share === 100
            ? 'Perfect score!'
            : share >= 70
              ? 'Nice work'
              : share >= 40
                ? 'Getting there'
                : 'Keep practicing',
      ),
      element(
        'div',
        'quiz-counts',
        count('Right', right, 'right'),
        count('Wrong', wrong, 'wrong'),
        count('Skipped', skipped, ''),
      ),
      review,
    );
    const again = button('Start over', () => {
      quiz.answers = quiz.questions.map(() => null);
      hinted.clear();
      save();
      go(0);
    });
    const explain = button('Explain my mistakes', () =>
      send(
        'Explain the quiz questions I got wrong:\n\n' +
          quiz.questions
            .flatMap((item, i) => {
              const chosen = quiz.answers[i];
              return chosen === null || chosen === item.answer
                ? []
                : [
                    `- ${item.question}\n  My answer: ${item.options[chosen]}\n  Right answer: ${item.options[item.answer]}`,
                  ];
            })
            .join('\n'),
      ),
    );
    explain.hidden = !wrong;
    const more = button('More questions', () =>
      send(
        `Give me another quiz on “${quiz.title}” with ${total} new questions, ` +
          (share >= 70
            ? 'a bit harder than the last one.'
            : 'focused on what I got wrong.'),
      ),
    );
    more.className = 'primary';
    footer.replaceChildren(again, element('span', ''), explain, more);
  }
  function draw() {
    // Redrawing removes the focused button, so keep focus in the panel.
    const focused = panel.contains(document.activeElement);
    title.textContent = title.title = quiz.title;
    drawBar();
    if (index < quiz.questions.length) drawQuestion();
    else drawResults();
    if (focused && !panel.contains(document.activeElement))
      panel.focus({ preventScroll: true });
  }
  panel.tabIndex = -1;
  panel.onkeydown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') close();
    else if (event.key === 'ArrowRight' && index < quiz.questions.length)
      go(index + 1);
    else if (event.key === 'ArrowLeft' && index) go(index - 1);
    else if (/^[a-h1-8]$/i.test(event.key)) {
      const pick = /\d/.test(event.key)
        ? Number(event.key) - 1
        : event.key.toLowerCase().charCodeAt(0) - 97;
      if (quiz.questions[index]?.options[pick] === undefined) return;
      choose(pick);
    } else return;
    event.preventDefault();
  };

  function open(from: string, focus = false) {
    const next = quizzes.get(from);
    if (!next) return;
    if (id !== from || !panel.isConnected) {
      if (id !== from) hinted.clear();
      id = from;
      quiz = next;
      // Carry on where the user stopped.
      const unanswered = quiz.answers.indexOf(null);
      index = unanswered < 0 ? quiz.questions.length : unanswered;
      draw();
    }
    compose.append(panel);
    if (focus) panel.focus({ preventScroll: true });
  }
  function close() {
    const focused = panel.contains(document.activeElement);
    panel.remove();
    if (focused)
      compose.querySelector('textarea')!.focus({ preventScroll: true });
  }
  return {
    open,
    /** A button in the chat that opens the quiz again. */
    card(from: string, saved: Quiz) {
      const live = quizzes.get(from) ?? saved;
      quizzes.set(from, live);
      const card = button('', () => open(from, true));
      card.className = 'quiz-card';
      card.title = 'Open quiz';
      card.append(
        icon('graduation-cap'),
        element(
          'span',
          '',
          element('strong', '', live.title),
          element('small', ''),
        ),
        icon('chevron-right'),
      );
      cards.set(from, card);
      describe(card, live);
      return card;
    },
    /** The current answers, for copies and files. */
    current: (from: string, saved: Quiz) => quizzes.get(from) ?? saved,
    /** Drop the quiz of a reply that is gone. */
    forget(from: string) {
      if (id === from) {
        close();
        id = '';
      }
      quizzes.delete(from);
      cards.delete(from);
    },
  };
}
