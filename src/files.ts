import { app, BrowserWindow, session, shell, type Session } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Marked } from 'marked';
import { makeExcel, makeSlides, makeWord, parseSheets, toCsv } from './office';
import type { MadeFile } from './chat-types';

/** Kinds the save dialog offers, in its order. */
export const saveKinds = [
  { name: 'PDF', extensions: ['pdf'] },
  { name: 'Word document', extensions: ['docx'] },
  { name: 'Markdown', extensions: ['md'] },
  { name: 'Text', extensions: ['txt'] },
  { name: 'Web page', extensions: ['html'] },
  { name: 'Excel workbook (tables only)', extensions: ['xlsx'] },
  { name: 'PowerPoint slides', extensions: ['pptx'] },
];
// Other endings could run something, or do harm as soon as a folder shows them.
const textKinds =
  /^(md|markdown|txt|csv|tsv|json|jsonl|html?|xml|svg|ya?ml|toml|ini|env|log|tex|bib|srt|vtt|ics|vcf|sql|css|scss|js|mjs|cjs|jsx|ts|tsx|py|ipynb|rb|php|java|kt|swift|c|h|cpp|hpp|cs|go|rs|r|lua|dart|sh|ps1|bat)$/;
// Opening a script would run it, so those are only shown in their folder.
const opens = /\.(pdf|docx|xlsx|pptx|md|markdown|txt|csv|tsv|json|log|html?)$/i;

/** A file name that is safe on every system, with an ending Unison can write. */
export function cleanName(name: string) {
  const base = (name.split(/[\\/]/).at(-1) ?? '')
    .replace(/[<>:"|?*\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '');
  const dot = base.lastIndexOf('.');
  let stem = (dot > 0 ? base.slice(0, dot) : base).trim();
  let kind = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  // Older Office formats can't be written, but their successors can.
  kind = { doc: 'docx', xls: 'xlsx', ppt: 'pptx' }[kind] ?? kind;
  if (!/^(pdf|docx|xlsx|pptx)$/.test(kind) && !textKinds.test(kind)) {
    if (kind) stem += '.' + kind;
    kind = 'txt';
  }
  // Windows keeps these names for devices, whatever follows them.
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem)) stem = '_' + stem;
  return (stem.slice(0, 80).trim() || 'Untitled') + '.' + kind;
}

function escapeHtml(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
const markdown = new Marked({
  gfm: true,
  renderer: {
    // Show tags as text, except line and page breaks.
    html: ({ text }) =>
      /^\s*<(br\s*\/?|div style="page-break-(after|before): ?always;?"><\/div)>\s*$/i.test(
        text,
      )
        ? text
        : escapeHtml(text),
    image: ({ text }) => escapeHtml(text),
  },
});
const pageStyle = `
  body { font: 10.5pt/1.5 'Segoe UI', system-ui, sans-serif; color: #1f1f1f; }
  h1 { font-size: 21pt; line-height: 1.2; margin: 0 0 12pt; }
  h2 { font-size: 14.5pt; margin: 16pt 0 5pt; }
  h3 { font-size: 12pt; margin: 12pt 0 4pt; }
  h4, h5, h6 { font-size: 11pt; margin: 12pt 0 4pt; }
  h1, h2, h3, h4, h5, h6 { break-after: avoid; }
  p, ul, ol { margin: 0 0 8pt; }
  ul, ol { padding-left: 20pt; }
  li { margin: 2pt 0; }
  li:has(> input) { list-style: none; margin-left: -16pt; }
  a { color: #0b57b0; }
  hr { border: 0; border-top: 1px solid #ccc; margin: 16pt 0; }
  blockquote { margin: 0 0 8pt; padding-left: 12pt; border-left: 3px solid #ccc; color: #555; }
  table { width: 100%; border-collapse: collapse; margin: 4pt 0 12pt; font-size: 10pt; }
  th, td { border: 0.5pt solid #ccc; padding: 4pt 7pt; text-align: left; vertical-align: top; }
  th { background: #f2f2f2; }
  thead { display: table-header-group; }
  tr, pre, blockquote { break-inside: avoid; }
  code { font: 9.5pt Consolas, monospace; background: #f3f3f3; padding: 1px 3px; border-radius: 3px; }
  pre { background: #f5f5f5; padding: 9pt; border-radius: 5px; white-space: pre-wrap; overflow-wrap: anywhere; }
  pre code { background: none; padding: 0; }
`;
function isPage(text: string) {
  return /^\s*(<!doctype html|<html[\s>])/i.test(text);
}
function webPage(text: string, title: string) {
  if (isPage(text)) return text;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>${pageStyle}  @media screen { body { max-width: 46rem; margin: 3rem auto; padding: 0 1.5rem; } }
</style>
</head>
<body>
${markdown.parse(text)}</body>
</html>
`;
}

// PDFs are printed from a hidden page that can't run scripts, reach the web or
// read files, because its text comes from a model.
const pages = new Map<string, string>();
let printer: Session | undefined;
function printSession() {
  if (printer) return printer;
  printer = session.fromPartition('print');
  printer.protocol.handle('unison-print', (request) => {
    const page = pages.get(new URL(request.url).hostname);
    return new Response(page ?? '', {
      status: page === undefined ? 404 : 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  });
  printer.webRequest.onBeforeRequest(({ url }, answer) =>
    answer({ cancel: !/^(unison-print|data):/.test(url) }),
  );
  printer.setPermissionRequestHandler((_contents, _permission, allow) =>
    allow(false),
  );
  return printer;
}
function pageCount(pdf: Buffer) {
  return pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length ?? 0;
}
async function makePdf(text: string, title: string) {
  const id = crypto.randomUUID();
  pages.set(id, webPage(text, title));
  const window = new BrowserWindow({
    show: false,
    webPreferences: { session: printSession(), javascript: false },
  });
  // A page that never finishes must not keep the reply waiting forever.
  const limit = setTimeout(() => window.destroy(), 45_000);
  try {
    await window.loadURL(`unison-print://${id}/`);
    const letter = /^(US|CA|MX|PH|CO|CL|VE)$/.test(app.getLocaleCountryCode());
    const print = (numbered = false, scale = 1) =>
      window.webContents.printToPDF({
        scale,
        pageSize: letter ? 'Letter' : 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        generateTaggedPDF: true,
        generateDocumentOutline: true,
        margins: { top: 0.75, bottom: 0.75, left: 0.8, right: 0.8 },
        displayHeaderFooter: numbered,
        headerTemplate: '<span></span>',
        footerTemplate:
          '<div style="width:100%;text-align:center;font:8px sans-serif;color:#777"><span class="pageNumber"></span></div>',
      });
    const pdf = await print();
    const count = pageCount(pdf);
    // A few lines alone on a second page look like a mistake.
    if (count === 2) {
      const smaller = await print(false, 0.86);
      if (pageCount(smaller) === 1) return smaller;
    }
    // Page numbers help in a longer document and look odd on a letter.
    return count > 2 && !isPage(text) ? await print(true) : pdf;
  } catch (error) {
    throw new Error('The PDF could not be laid out.', { cause: error });
  } finally {
    clearTimeout(limit);
    pages.delete(id);
    window.destroy();
  }
}

/** Models often wrap a whole file in a code block; the fence isn't part of it. */
function withoutFence(text: string) {
  return (
    /^\s*(`{3,}|~{3,})[^\n`]*\n([\s\S]*?)\n?\1\s*$/.exec(text)?.[2] ?? text
  );
}
/** Turn text into the kind of file its name asks for. */
export async function renderFile(name: string, source: string) {
  const kind = path.extname(name).slice(1).toLowerCase();
  const text = withoutFence(source.replace(/\r\n?/g, '\n'));
  if (!text.trim()) throw new Error('The file would be empty.');
  const title =
    /^#\s+(.+)$/m.exec(text)?.[1].replace(/[*_`]/g, '') ??
    path.basename(name, path.extname(name));
  switch (kind) {
    case 'pdf':
      return makePdf(text, title);
    case 'docx':
      return makeWord(text);
    case 'pptx':
      return makeSlides(text);
    case 'xlsx': {
      const sheets = parseSheets(text);
      if (!sheets.length)
        throw new Error(
          'There is no table to put in a spreadsheet. Write one as a Markdown table.',
        );
      return makeExcel(sheets);
    }
    case 'csv': {
      const table = /^\s*\|.+\|\s*$/m.test(text) && parseSheets(text)[0];
      // The mark at the start tells Excel that accents are written as UTF-8.
      return '\ufeff' + (table ? toCsv(table.rows) : text);
    }
    case 'html':
    case 'htm':
      return /<\/?[a-z][^>]*>/i.test(text) ? text : webPage(text, title);
    default:
      return text;
  }
}

/** Files that models make, kept together in one folder. */
export class Files {
  constructor(readonly folder: string) {}
  async create(name: string, text: string): Promise<MadeFile> {
    const clean = cleanName(name);
    const data = await renderFile(clean, text);
    await fs.mkdir(this.folder, { recursive: true });
    const kind = path.extname(clean);
    const stem = clean.slice(0, -kind.length);
    for (let n = 1; ; n++) {
      const file = path.join(
        this.folder,
        n > 1 ? `${stem} (${n})${kind}` : clean,
      );
      try {
        // Never replaces a file: the earlier one may have been edited since.
        await fs.writeFile(file, data, { flag: 'wx' });
        return {
          name: path.basename(file),
          path: file,
          size: Buffer.byteLength(data),
          pages:
            kind === '.pdf' && Buffer.isBuffer(data)
              ? pageCount(data)
              : undefined,
          text: text.slice(0, 24_000),
        };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || n > 999)
          throw error;
      }
    }
  }
  private async find(file: string) {
    // The window may only ask for files that were made here.
    if (path.dirname(path.resolve(file)) !== path.resolve(this.folder))
      throw new Error('Unison didn’t make that file.');
    await fs.access(file).catch(() => {
      throw new Error('That file was moved or deleted.');
    });
    return path.resolve(file);
  }
  async open(name: string) {
    const file = await this.find(name);
    if (!opens.test(file)) return shell.showItemInFolder(file);
    const problem = await shell.openPath(file);
    // Nothing installed for this type, so at least show where it is.
    if (problem) shell.showItemInFolder(file);
  }
  async show(name: string) {
    shell.showItemInFolder(await this.find(name));
  }
}

const verbs =
  'make|create|write|generate|build|draft|export|save|turn|convert|prepare|put|give|produce';
const wantedKinds: [RegExp, string][] = [
  [/\bpdfs?\b/i, 'pdf'],
  [/\b(docx?|word (doc|document|file))\b/i, 'docx'],
  [/\b(xlsx?|excel|spreadsheet)\b/i, 'xlsx'],
  [/\b(pptx?|power ?point|slides|slide ?(deck|show))\b/i, 'pptx'],
  [/\bcsv\b/i, 'csv'],
  [/\b(markdown|md) file\b|\.md\b/i, 'md'],
  [/\b(text|txt) file\b|\.txt\b/i, 'txt'],
  [/\bhtml (file|page)\b|\.html\b/i, 'html'],
];
/** The kind of file a message plainly asks for, if any. */
export function wantedFile(message: string) {
  const asks = new RegExp(
    `^\\W*((please|now|ok(ay)?|hey|can you|could you|would you|will you|i (want|need) you to|help me)[,\\s]+)*(${verbs})\\b`,
    'i',
  ).test(message);
  return asks
    ? wantedKinds.find(([pattern]) => pattern.test(message))?.[1]
    : undefined;
}
