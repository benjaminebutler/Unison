const marker = /(?:^|\n\n)Attachment: ([^\n]+\.\w+)\n/;

/** Separate what was typed from the text files sent along with it. */
export function splitAttachments(content: string) {
  const parts = content.split(new RegExp(marker, 'g'));
  const files: { name: string; text: string }[] = [];
  for (let i = 1; i < parts.length; i += 2)
    files.push({ name: parts[i], text: parts[i + 1] });
  return { text: parts[0], files };
}
export function chatTitle(content: string) {
  const { text, files } = splitAttachments(content);
  return (text.trim() || files[0]?.text || content || 'Image')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 68);
}
/** A readable model name without the publisher or file format. */
export function modelLabel(name: string) {
  const [model, tag = ''] = name.slice(name.lastIndexOf('/') + 1).split(':');
  const base = model.replace(/[-_.]gguf$/i, '');
  const version = tag.replace(/\.gguf$/i, '');
  if (!version || version === 'latest') return base;
  return version.toLowerCase().startsWith(base.toLowerCase())
    ? version
    : base + ' ' + version;
}

const citation =
  /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`)|[ \t]*\[(\d+(?:\s*,\s*\d+)*)\](?!\()/g;
/** Remove markers such as [1] that point at a source; code is left alone. */
export function withoutCitations(text: string, sources: number) {
  if (!sources) return text;
  return text.replace(citation, (match, code?: string, numbers?: string) =>
    code ||
    !numbers!.split(',').every((n) => Number(n) >= 1 && Number(n) <= sources)
      ? match
      : '',
  );
}

/** Split a command line. Double quotes keep spaces; Windows paths work as is. */
export function splitCommand(text: string) {
  return (text.match(/(?:"[^"]*"|[^\s"])+/g) ?? []).map((part) =>
    part.replaceAll('"', ''),
  );
}
export function joinCommand(parts: string[]) {
  return parts
    .map((part) => (/\s/.test(part) || !part ? `"${part}"` : part))
    .join(' ');
}
