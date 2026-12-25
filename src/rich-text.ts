import DOMPurify from 'dompurify';
import { Marked, type Token } from 'marked';
import { icon } from './models-page';
import { withoutCitations } from './text';

const escapeText = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const markdown = new Marked({
  gfm: true,
  renderer: {
    html: ({ text }) => escapeText(text),
    image: ({ text }) => escapeText(text),
    link({ href, tokens }) {
      const url = escapeText(href).replaceAll('"', '&quot;');
      return `<a href="${url}">${this.parser.parseInline(tokens)}</a>`;
    },
  },
});

const endings: Record<string, string> = {
  javascript: 'js',
  typescript: 'ts',
  python: 'py',
  markdown: 'md',
  text: 'txt',
  plaintext: 'txt',
  shell: 'sh',
  bash: 'sh',
  powershell: 'ps1',
  batch: 'bat',
  ruby: 'rb',
  rust: 'rs',
  golang: 'go',
  kotlin: 'kt',
  csharp: 'cs',
  'c++': 'cpp',
  latex: 'tex',
  yml: 'yaml',
};
function fileEnding(language: string) {
  const name = language
    .trim()
    .toLowerCase()
    .split(/[\s{:]/)[0];
  return endings[name] ?? (name || 'txt');
}

function codeBlock(language: string) {
  const block = document.createElement('section');
  block.className = 'code-block';
  const header = document.createElement('header');
  const label = document.createElement('span');
  label.textContent = language || 'Code';
  const copy = document.createElement('button');
  copy.className = 'copy';
  copy.title = 'Copy code';
  copy.ariaLabel = 'Copy code';
  const pre = document.createElement('pre');
  const code = document.createElement('code');
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code.textContent ?? '');
      copy.classList.add('copied');
      setTimeout(() => copy.classList.remove('copied'), 1200);
    } catch {
      copy.title = 'Could not copy code';
    }
  };
  const save = document.createElement('button');
  save.className = 'save';
  save.title = save.ariaLabel = 'Save code as a file';
  save.append(icon('download'));
  save.onclick = () =>
    void window.unisonChat
      .saveText('code', code.textContent ?? '', fileEnding(language))
      .catch(() => (save.title = 'Could not save the file'));
  pre.append(code);
  header.append(label, save, copy);
  block.append(header, pre);
  return block;
}

function formatBlock(token: Token) {
  const wrapper = document.createElement('div');
  // An answer such as "391." is a sentence, not an empty numbered list.
  if (
    token.type === 'list' &&
    token.items.every((item: { text: string }) => !item.text.trim())
  ) {
    const line = document.createElement('p');
    line.textContent = token.raw.trim();
    wrapper.append(line);
    return wrapper;
  }
  if (token.type === 'table') wrapper.className = 'table-scroll';
  const html = markdown.parser([token]);
  wrapper.append(
    DOMPurify.sanitize(html, {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS: [
        'p',
        'br',
        'strong',
        'em',
        'del',
        'code',
        'pre',
        'blockquote',
        'ul',
        'ol',
        'li',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'h6',
        'hr',
        'table',
        'thead',
        'tbody',
        'tr',
        'th',
        'td',
        'a',
      ],
      ALLOWED_ATTR: ['start', 'align', 'href'],
      ALLOWED_URI_REGEXP: /^https?:\/\//i,
    }) ?? document.createTextNode(token.raw),
  );
  for (const link of wrapper.querySelectorAll('a')) link.title = link.href;
  return wrapper;
}

// Keep finished blocks and the active code panel in place between stream updates.
// Growing text only changes its last blocks, so earlier ones aren't parsed again.
export function createTextRenderer(
  container: HTMLElement,
  sources: () => number = () => 0,
) {
  const previous: {
    raw: string;
    type: string;
    language: string;
    node: HTMLElement;
    end: number;
  }[] = [];
  let parsed = '';
  return (raw: string) => {
    let source = raw.replace(/\r\n?/g, '\n');
    if (sources())
      source = withoutCitations(source, sources())
        // Hide a marker that is still being written.
        .replace(/[ \t]*\[[\d, ]*$/, '');
    const settled = source.startsWith(parsed)
      ? Math.max(0, previous.length - 2)
      : 0;
    let end = settled ? previous[settled - 1].end : 0;
    parsed = source;
    const tokens = markdown
      .lexer(source.slice(end))
      .map((token) => ({ token, end: (end += token.raw.length) }))
      .filter(({ token }) => token.type !== 'space');
    tokens.forEach(({ token, end }, offset) => {
      const i = settled + offset;
      const old = previous[i];
      if (old?.raw === token.raw && old.type === token.type) {
        old.end = end;
        return;
      }
      const language = token.type === 'code' ? (token.lang ?? '') : '';
      const isCode = token.type === 'code';
      const node = isCode
        ? old?.type === 'code' && old.language === language
          ? old.node
          : codeBlock(language)
        : formatBlock(token);
      if (isCode) node.querySelector('code')!.textContent = token.text;
      if (!old) {
        container.append(node);
        if (
          container.closest('.streaming') &&
          !matchMedia('(prefers-reduced-motion: reduce)').matches
        )
          node.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 140 });
      } else if (old.node !== node) {
        old.node.replaceWith(node);
      }
      previous[i] = { raw: token.raw, type: token.type, language, node, end };
    });
    for (const stale of previous.splice(settled + tokens.length))
      stale.node.remove();
  };
}

export function renderText(
  container: HTMLElement,
  source: string,
  sources = 0,
) {
  createTextRenderer(container, () => sources)(source);
}
