export function renderText(container: HTMLElement, source: string) {
  const fence = /^```([^\n`]*)\n([\s\S]*?)(?:^```[ \t]*(?:\n|$)|(?![\s\S]))/gm;
  let end = 0;
  for (const match of source.matchAll(fence)) {
    inline(container, source.slice(end, match.index));
    const block = document.createElement('section');
    block.className = 'code-block';
    const bar = document.createElement('header');
    const language = document.createElement('span');
    language.textContent = match[1].trim() || 'Code';
    const copy = document.createElement('button');
    copy.className = 'copy';
    copy.title = 'Copy code';
    copy.setAttribute('aria-label', 'Copy code');
    const raw = match[2].replace(/\n$/, '');
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(raw);
        copy.classList.add('copied');
        setTimeout(() => copy.classList.remove('copied'), 1200);
      } catch {
        copy.title = 'Could not copy code';
      }
    };
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = raw;
    pre.append(code);
    bar.append(language, copy);
    block.append(bar, pre);
    container.append(block);
    end = match.index + match[0].length;
  }
  inline(container, source.slice(end));
}
function inline(container: HTMLElement, source: string) {
  for (const part of source.split(/(`[^`\n]+`)/g)) {
    if (part.length > 1 && part.startsWith('`') && part.endsWith('`')) {
      const code = document.createElement('code');
      code.textContent = part.slice(1, -1);
      container.append(code);
    } else {
      container.append(part);
    }
  }
}
