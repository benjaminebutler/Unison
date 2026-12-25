import { readLegacy } from './read-legacy';
import { strFromU8, unzip, type Unzipped } from 'fflate';

export type Reading = {
  text: string;
  /** Pages of a scanned document. */
  images: File[];
  /** Something the user should know, such as a file that was shortened. */
  note: string;
};
/** Longer files would push everything else out of a local model's context. */
const most = 120_000;
export const largestFile = 50 * 1024 * 1024;

type Entries = Record<string, string>;

function parseXml(source: string | undefined) {
  if (!source) throw new Error('it is damaged');
  return new DOMParser().parseFromString(source, 'application/xml');
}
/** Elements by name, whatever prefix the file uses for them. */
function all(parent: Document | Element, name: string) {
  return [...parent.getElementsByTagNameNS('*', name)];
}
function attribute(element: Element | undefined, name: string) {
  return (
    [...(element?.attributes ?? [])].find((a) => a.localName === name)?.value ??
    ''
  );
}
function cell(text: string) {
  return text.replace(/\s*\n\s*/g, ' ').replaceAll('|', '\\|');
}
function table(rows: string[][]) {
  const width = Math.max(0, ...rows.map((row) => row.length));
  if (!width) return '';
  const line = (row: string[]) =>
    '| ' +
    Array.from({ length: width }, (_, i) => cell(row[i] ?? '')).join(' | ') +
    ' |';
  return [
    line(rows[0]),
    '|' + ' --- |'.repeat(width),
    ...rows.slice(1).map(line),
  ].join('\n');
}

function wordText(parent: Element): string {
  let text = '';
  for (const node of parent.children) {
    const name = node.localName;
    if (name === 't') text += node.textContent;
    else if (name === 'tab') text += '\t';
    else if (name === 'br' || name === 'cr') text += '\n';
    // Skip text removed with tracked changes, and the older copy of a shape.
    else if (!/^(del|moveFrom|Fallback|pPr|rPr|instrText)$/.test(name))
      text += wordText(node);
  }
  return text;
}
function readWord(files: Entries) {
  const body = all(parseXml(files['word/document.xml']), 'body')[0];
  if (!body) throw new Error('it is damaged');
  const read = (parent: Element): string[] =>
    [...parent.children].flatMap((node) => {
      if (node.localName === 'tbl')
        return [
          table(
            [...node.children]
              .filter((row) => row.localName === 'tr')
              .map((row) =>
                [...row.children]
                  .filter((item) => item.localName === 'tc')
                  .map((item) => read(item).join(' ')),
              ),
          ),
        ];
      if (node.localName !== 'p')
        return /^(sdt|sdtContent|customXml|ins)$/.test(node.localName)
          ? read(node)
          : [];
      const text = wordText(node).trim();
      if (!text) return [];
      const style = attribute(all(node, 'pStyle')[0], 'val');
      const level = /^(?:heading|berschrift|titre)\s?(\d)/i.exec(style)?.[1];
      if (level) return ['#'.repeat(Number(level)) + ' ' + text];
      if (/^title$/i.test(style)) return ['# ' + text];
      return [(all(node, 'numPr').length ? '- ' : '') + text];
    });
  const notes = ['word/footnotes.xml', 'word/endnotes.xml'].flatMap((name) =>
    files[name]
      ? all(parseXml(files[name]), 'p').map((p) => wordText(p).trim())
      : [],
  );
  return [...read(body), ...notes.filter(Boolean)].join('\n\n');
}

/** Where the parts named in a document's relations file are. */
function relations(files: Entries, folder: string, part: string) {
  const source = files[`${folder}/_rels/${part}.rels`];
  return new Map(
    (source ? all(parseXml(source), 'Relationship') : []).map((item) => {
      const target = attribute(item, 'Target');
      return [
        attribute(item, 'Id'),
        target.startsWith('/')
          ? target.slice(1)
          : new URL(target, 'file:///' + folder + '/').pathname.slice(1),
      ];
    }),
  );
}
function csvField(value: string) {
  return /[",\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}
/** Excel stores dates as days since 1900 and only the format tells them apart. */
function excelDate(value: number, from1904: boolean) {
  const date = new Date(
    Math.round((value + (from1904 ? 1462 : 0) - 25569) * 86400) * 1000,
  );
  if (Number.isNaN(date.getTime())) return String(value);
  const text = date.toISOString();
  if (value < 1) return text.slice(11, 19);
  return value % 1 ? text.slice(0, 16).replace('T', ' ') : text.slice(0, 10);
}
function readExcel(files: Entries) {
  const book = parseXml(files['xl/workbook.xml']);
  const strings = files['xl/sharedStrings.xml']
    ? all(parseXml(files['xl/sharedStrings.xml']), 'si').map((item) =>
        all(item, 't')
          // Leave out the pronunciation hints of Asian text.
          .filter((t) => t.parentElement?.localName !== 'rPh')
          .map((t) => t.textContent)
          .join(''),
      )
    : [];
  const dates = new Set<number>();
  if (files['xl/styles.xml']) {
    const styles = parseXml(files['xl/styles.xml']);
    const custom = new Set(
      all(styles, 'numFmt')
        .filter((item) =>
          /[dmyhs]/i.test(
            attribute(item, 'formatCode').replace(
              /"[^"]*"|\[[^\]]*\]|\\./g,
              '',
            ),
          ),
        )
        .map((item) => Number(attribute(item, 'numFmtId'))),
    );
    all(all(styles, 'cellXfs')[0] ?? styles, 'xf').forEach((item, index) => {
      const id = Number(attribute(item, 'numFmtId'));
      if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || custom.has(id))
        dates.add(index);
    });
  }
  const from1904 = /^(1|true)$/.test(
    attribute(all(book, 'workbookPr')[0], 'date1904'),
  );
  const parts = relations(files, 'xl', 'workbook.xml');
  return all(book, 'sheet')
    .flatMap((sheet) => {
      // The sheet's own number is also called an id, so ask for the relation.
      const link = [...sheet.attributes].find(
        (a) => a.localName === 'id' && a.prefix,
      )?.value;
      const source = files[parts.get(link ?? '') ?? ''];
      if (!source) return [];
      const lines: string[] = [];
      for (const row of all(parseXml(source), 'row')) {
        const values: string[] = [];
        for (const item of row.children) {
          if (item.localName !== 'c') continue;
          const letters = /^[A-Z]+/.exec(attribute(item, 'r'))?.[0];
          const column = letters
            ? [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) -
              1
            : values.length;
          const type = attribute(item, 't');
          const raw = all(item, 'v')[0]?.textContent ?? '';
          let value = raw;
          if (type === 's') value = strings[Number(raw)] ?? '';
          else if (type === 'inlineStr')
            value = all(item, 't')
              .map((t) => t.textContent)
              .join('');
          else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE';
          else if (!type || type === 'n')
            if (raw && dates.has(Number(attribute(item, 's'))))
              value = excelDate(Number(raw), from1904);
          while (values.length < column && column < 16_384) values.push('');
          values[column] = value;
        }
        const line = values.map(csvField).join(',').replace(/,+$/, '');
        if (line) lines.push(line);
      }
      return [`## Sheet: ${attribute(sheet, 'name')}\n${lines.join('\n')}`];
    })
    .join('\n\n');
}

function readSlides(files: Entries) {
  const parts = relations(files, 'ppt', 'presentation.xml');
  const text = (source: string) =>
    all(parseXml(source), 'p')
      .map((p) =>
        all(p, 't')
          .map((t) => t.textContent)
          .join(''),
      )
      .filter((line) => line.trim())
      .join('\n');
  return all(parseXml(files['ppt/presentation.xml']), 'sldId')
    .flatMap((slide, index) => {
      const link = [...slide.attributes].find(
        (a) => a.localName === 'id' && a.prefix,
      )?.value;
      const path = parts.get(link ?? '') ?? '';
      if (!files[path]) return [];
      const notes = [
        ...relations(files, 'ppt/slides', path.split('/').at(-1)!).values(),
      ].find((target) => target.includes('notesSlide'));
      const spoken = notes && files[notes] ? text(files[notes]) : '';
      return [
        `## Slide ${index + 1}\n${text(files[path])}` +
          (spoken ? '\nNotes: ' + spoken : ''),
      ];
    })
    .join('\n\n');
}

function readOpenDocument(files: Entries) {
  const body = all(parseXml(files['content.xml']), 'body')[0];
  if (!body) throw new Error('it is damaged');
  const inline = (node: Node): string =>
    [...node.childNodes]
      .map((child) => {
        if (!(child instanceof Element)) return child.textContent ?? '';
        if (child.localName === 's')
          return ' '.repeat(Number(attribute(child, 'c')) || 1);
        if (child.localName === 'tab') return '\t';
        if (child.localName === 'line-break') return '\n';
        return child.localName === 'annotation' ? '' : inline(child);
      })
      .join('');
  const read = (parent: Element): string[] =>
    [...parent.children].flatMap((node) => {
      const name = node.localName;
      if (name === 'h')
        return [
          '#'.repeat(Number(attribute(node, 'outline-level')) || 1) +
            ' ' +
            inline(node),
        ];
      if (name === 'p') return inline(node).trim() ? [inline(node)] : [];
      if (name === 'list-item') return ['- ' + read(node).join(' ')];
      if (name === 'tracked-changes') return [];
      if (name !== 'table') return read(node);
      const rows = all(node, 'table-row').flatMap((row) => {
        const values = [...row.children].flatMap((item) => {
          const value = read(item).join(' ');
          const times = Number(attribute(item, 'number-columns-repeated')) || 1;
          // Empty cells are repeated thousands of times to fill the sheet.
          return Array<string>(
            value ? Math.min(times, 200) : Math.min(times, 50),
          ).fill(value);
        });
        while (values.length && !values.at(-1)) values.pop();
        return values.length ? [values] : [];
      });
      const title = attribute(node, 'name');
      return [(title ? `## ${title}\n` : '') + table(rows)];
    });
  return read(body).join('\n\n');
}

function pageText(source: string) {
  const page = new DOMParser().parseFromString(source, 'text/html');
  page.querySelectorAll('script,style,template').forEach((el) => el.remove());
  for (const block of page.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6,br,tr'))
    block.append('\n');
  return (page.body.textContent ?? '').replace(/[ \t]*\n\s*/g, '\n\n').trim();
}
function readBook(files: Entries) {
  const path = attribute(
    all(parseXml(files['META-INF/container.xml']), 'rootfile')[0],
    'full-path',
  );
  const book = parseXml(files[path]);
  const items = new Map(
    all(book, 'item').map((item) => [
      attribute(item, 'id'),
      decodeURIComponent(
        new URL(attribute(item, 'href'), 'file:///' + path).pathname.slice(1),
      ),
    ]),
  );
  return all(book, 'itemref')
    .map((item) => files[items.get(attribute(item, 'idref')) ?? ''])
    .filter(Boolean)
    .map(pageText)
    .join('\n\n');
}

function readRichText(source: string) {
  let output = '';
  // Each group remembers whether it holds text or, say, a list of fonts.
  const groups: { hidden: boolean; fallback: number }[] = [];
  let state = { hidden: false, fallback: 1 };
  let skip = 0;
  const decoder = new TextDecoder('windows-1252');
  const token =
    /\\([a-z]+)(-?\d+)? ?|\\'([\da-f]{2})|\\([^a-z])|([{}])|[\r\n]+|([^\\{}\r\n]+)/gi;
  for (const [, word, number, hex, symbol, brace, text] of source.matchAll(
    token,
  )) {
    if (brace === '{') groups.push({ ...state });
    else if (brace === '}') state = groups.pop() ?? state;
    else if (symbol === '*') state.hidden = true;
    else if (word) {
      if (
        /^(fonttbl|colortbl|stylesheet|info|pict|header|footer|themedata|datastore|listtable|listoverridetable|rsidtbl|generator|object)$/.test(
          word,
        )
      )
        state.hidden = true;
      else if (state.hidden) continue;
      else if (/^(par|line|row|sect|page)$/.test(word)) output += '\n';
      else if (word === 'tab' || word === 'cell') output += '\t';
      else if (word === 'uc') state.fallback = Number(number);
      else if (word === 'u') {
        output += String.fromCharCode(Number(number) & 0xffff);
        skip = state.fallback;
      } else
        output +=
          {
            emdash: '—',
            endash: '–',
            bullet: '•',
            lquote: '‘',
            rquote: '’',
            ldblquote: '“',
            rdblquote: '”',
          }[word] ?? '';
    } else if (state.hidden) continue;
    else if (hex) {
      if (skip) skip--;
      else output += decoder.decode(new Uint8Array([parseInt(hex, 16)]));
    } else if (symbol)
      output += symbol === '~' ? ' ' : /[\\{}]/.test(symbol) ? symbol : '';
    else if (text) {
      output += text.slice(skip);
      skip = Math.max(0, skip - text.length);
    }
  }
  return output.trim();
}

function readNotebook(source: string) {
  let cells: { cell_type: string; source: string | string[] }[];
  try {
    ({ cells } = JSON.parse(source));
    if (!Array.isArray(cells)) return source;
  } catch {
    return source;
  }
  return cells
    .map((item) => {
      const text = [item.source].flat().join('');
      return item.cell_type === 'code' ? '```\n' + text + '\n```' : text;
    })
    .join('\n\n');
}

/** One part of an e-mail: headers, a blank line, then text or more parts. */
function readMail(source: string): string {
  const split = source.search(/\n\n/);
  const head = source.slice(0, split).replace(/\n[ \t]+/g, ' ');
  const body = source.slice(split + 2);
  const header = (name: string) =>
    new RegExp('^' + name + ':[ \\t]*(.*)$', 'im').exec(head)?.[1] ?? '';
  const type = header('Content-Type');
  const boundary = /boundary="?([^";]+)"?/i.exec(type)?.[1];
  if (boundary) {
    const parts = body
      .split('--' + boundary)
      .slice(1)
      .filter((part) => !part.startsWith('--'))
      .map((part) => part.replace(/^\n/, ''));
    const plain = /alternative/i.test(type)
      ? parts.find((part) => /^content-type: text\/plain/im.test(part))
      : undefined;
    return (plain ? [plain] : parts).map(readMail).filter(Boolean).join('\n\n');
  }
  const name = /name="?([^";]+)"?/i.exec(
    header('Content-Disposition') + ';' + type,
  )?.[1];
  if (type && !/^(text|message)\//i.test(type))
    return `[Attached file: ${name ?? type}]`;
  const charset = /charset="?([\w-]+)"?/i.exec(type)?.[1] ?? 'utf-8';
  const decodeBytes = (bytes: string) => {
    try {
      return new TextDecoder(charset).decode(
        Uint8Array.from(bytes, (letter) => letter.charCodeAt(0) & 255),
      );
    } catch {
      return bytes;
    }
  };
  const encoding = header('Content-Transfer-Encoding').trim().toLowerCase();
  const hex = (text: string) =>
    text.replace(/=([\da-f]{2})/gi, (_, code) =>
      String.fromCharCode(parseInt(code, 16)),
    );
  let text = body;
  if (encoding === 'base64')
    text = decodeBytes(atob(body.replace(/[^\w+/=]/g, '')));
  else if (encoding === 'quoted-printable')
    text = decodeBytes(hex(body.replace(/=\n/g, '')));
  return /^text\/html/i.test(type) ? pageText(text) : text.trim();
}
function readEmail(source: string) {
  const head = source
    .slice(0, source.search(/\n\n/))
    .replace(/\n[ \t]+/g, ' ')
    .split('\n')
    .filter((line) => /^(from|to|cc|date|subject):/i.test(line));
  return head.join('\n') + '\n\n' + readMail(source);
}

/** Plain text in any common encoding, or undefined if the file isn't text. */
function decodeText(data: Uint8Array) {
  if (data[0] === 0xff && data[1] === 0xfe)
    return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 0xfe && data[1] === 0xff)
    return new TextDecoder('utf-16be').decode(data);
  const start = data.subarray(0, 65_536);
  if (start.includes(0)) return undefined;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    // Older Windows files. Control characters mean it isn't text after all.
    const odd = start.filter((byte) => byte < 9 || (byte > 13 && byte < 32));
    return odd.length > start.length * 0.01
      ? undefined
      : new TextDecoder('windows-1252').decode(data);
  }
}

const wantedParts =
  /^(word\/(document|footnotes|endnotes)\.xml|xl\/(workbook|sharedStrings|styles)\.xml|xl\/worksheets\/[^/]+\.xml|ppt\/presentation\.xml|ppt\/(slides|notesSlides)\/[^/]+\.xml|.*\.rels|content\.xml|META-INF\/container\.xml|.*\.(opf|x?html?))$/i;
function unpack(data: Uint8Array, names: string[], keep: RegExp) {
  let room = 150e6;
  return new Promise<Unzipped>((resolve, reject) =>
    unzip(
      data,
      {
        filter: ({ name, originalSize }) => {
          names.push(name);
          // A tiny file can unpack to gigabytes, so stop at a sane amount.
          return keep.test(name) && (room -= originalSize) > 0;
        },
      },
      (error, files) =>
        error ? reject(new Error('it is damaged')) : resolve(files),
    ),
  );
}
async function readArchive(data: Uint8Array) {
  const names: string[] = [];
  const parts = await unpack(data, names, wantedParts);
  const files: Entries = {};
  for (const [name, part] of Object.entries(parts))
    files[name] = decodeText(part) ?? strFromU8(part);
  if (files['word/document.xml']) return readWord(files);
  if (files['xl/workbook.xml']) return readExcel(files);
  if (files['ppt/presentation.xml']) return readSlides(files);
  if (files['META-INF/container.xml']) return readBook(files);
  if (files['content.xml'] && names.includes('mimetype'))
    return readOpenDocument(files);
  if (names.includes('xl/workbook.bin'))
    throw new Error('it is a binary workbook. Save it as .xlsx first');
  // An ordinary zip: say what is inside, and include the files that are text.
  const list = names.filter((name) => !name.endsWith('/'));
  let text = 'Files in this archive:\n' + list.slice(0, 500).join('\n');
  const inside = await unpack(data, [], /(^|\/)[^/]+$/);
  for (const [name, part] of Object.entries(inside)) {
    if (text.length > most) break;
    if (part.length > 500_000) continue;
    const content = decodeText(part);
    if (content?.trim()) text += `\n\n--- ${name} ---\n${content}`;
  }
  return text;
}

/** Get the text out of nearly any document, whatever its name claims it is. */
export async function readFile(file: File): Promise<Reading> {
  const data = new Uint8Array(await file.arrayBuffer());
  const starts = (text: string) =>
    [...text].every((letter, i) => data[i] === letter.charCodeAt(0));
  let reading: Reading = { text: '', images: [], note: '' };
  if (starts('%PDF')) {
    const { readPdf } = await import('./read-pdf');
    reading = await readPdf(data, file.name, most);
  } else if (starts('PK\x03\x04')) reading.text = await readArchive(data);
  else if (starts('{\\rtf'))
    reading.text = readRichText(new TextDecoder('windows-1252').decode(data));
  else if (starts('\xd0\xcf\x11\xe0')) {
    const old = readLegacy(data, excelDate);
    reading.text =
      typeof old === 'string'
        ? old
        : old
            .map(
              ({ name, rows }) =>
                `## Sheet: ${name}\n` +
                rows
                  .filter(Boolean)
                  .map((row) => row.map((v) => csvField(String(v))).join(','))
                  .join('\n'),
            )
            .join('\n\n');
  } else {
    const text = decodeText(data);
    if (text === undefined) throw new Error('this type can’t be read');
    reading.text = text;
    if (/\.ipynb$/i.test(file.name)) reading.text = readNotebook(text);
    else if (/\.eml$/i.test(file.name))
      reading.text = readEmail(text.replace(/\r\n?/g, '\n'));
    else if (/\.html?$/i.test(file.name) && text.length > 40_000) {
      // Saved web pages are mostly scripts and styles.
      reading.text = pageText(text);
      reading.note = 'it is a large web page, so only its text is read';
    }
  }
  reading.text = reading.text.replace(/\r\n?/g, '\n').trim();
  if (!reading.text) throw new Error('it has no text in it');
  if (reading.text.length > most) {
    const share = Math.floor((most / reading.text.length) * 100);
    reading.note ||= `it is long, so only the first ${share || 1}% is read`;
    reading.text = reading.text.slice(0, most);
  }
  if (/fit$|^it is long/.test(reading.note))
    reading.text += '\n[The file is longer; the rest was left out.]';
  return reading;
}
