import { lexer, type Token, type Tokens } from 'marked';
import { strToU8, zipSync } from 'fflate';

// Word, Excel and PowerPoint files are zipped XML. Only the parts needed for
// clean, editable documents are written here.
const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const office = 'http://schemas.openxmlformats.org';
const relation = office + '/officeDocument/2006/relationships';

function escapeXml(text: string) {
  return (
    text
      // Control characters aren't allowed in XML, even when escaped.
      .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
  );
}
function pack(
  main: string,
  parts: Record<string, string>,
  types: Record<string, string>,
) {
  const files: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="${office}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${Object.entries(
      types,
    )
      .map(
        ([name, type]) =>
          `<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`,
      )
      .join('')}</Types>`,
    '_rels/.rels': relations([['officeDocument', main]]),
    ...parts,
  };
  return Buffer.from(
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, xml]) => [
          name,
          strToU8(xmlHeader + xml),
        ]),
      ),
    ),
  );
}
/** Links between parts. Their ids are rId1, rId2 and so on, in order. */
function relations(items: [type: string, target: string][]) {
  return `<Relationships xmlns="${office}/package/2006/relationships">${items
    .map(
      ([type, target], index) =>
        `<Relationship Id="rId${index + 1}" Type="${relation}/${type}" Target="${escapeXml(target)}"${type === 'hyperlink' ? ' TargetMode="External"' : ''}/>`,
    )
    .join('')}</Relationships>`;
}

type Run = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  link?: string;
};
const entities: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};
/** Flatten nested Markdown into stretches of text with one look each. */
function runs(tokens: Token[] = [], look: Omit<Run, 'text'> = {}): Run[] {
  return tokens.flatMap((token): Run[] => {
    switch (token.type) {
      case 'strong':
        return runs(token.tokens, { ...look, bold: true });
      case 'em':
        return runs(token.tokens, { ...look, italic: true });
      case 'del':
        return runs(token.tokens, { ...look, strike: true });
      case 'link':
        return runs(token.tokens, {
          ...look,
          link: /^(https?|mailto):/i.test(token.href) ? token.href : undefined,
        });
      case 'codespan':
        return [{ ...look, code: true, text: token.text }];
      case 'br':
        return [{ ...look, text: '\n' }];
      case 'html':
        return [
          { ...look, text: /^<br\s*\/?>$/i.test(token.raw) ? '\n' : token.raw },
        ];
      default:
        if ('tokens' in token && token.tokens?.length)
          return runs(token.tokens, look);
        return [
          {
            ...look,
            text: String('text' in token ? token.text : token.raw).replace(
              /&(amp|lt|gt|quot|#39);/g,
              (whole) => entities[whole],
            ),
          },
        ];
    }
  });
}
function plainText(tokens: Token[] = []) {
  return runs(tokens)
    .map((run) => run.text)
    .join('');
}

export function makeWord(markdown: string) {
  const links: [string, string][] = [
    ['styles', 'styles.xml'],
    ['numbering', 'numbering.xml'],
  ];
  // Every numbered list counts from its own start.
  const starts: number[] = [];
  const line = (items: Run[]) =>
    items
      .map((run) => {
        const look =
          (run.link ? '<w:rStyle w:val="Hyperlink"/>' : '') +
          (run.code
            ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>'
            : '') +
          (run.bold ? '<w:b/>' : '') +
          (run.italic ? '<w:i/>' : '') +
          (run.strike ? '<w:strike/>' : '');
        const text = run.text
          .split('\n')
          .map((part) => `<w:t xml:space="preserve">${escapeXml(part)}</w:t>`)
          .join('<w:br/>');
        const xml = `<w:r>${look && `<w:rPr>${look}</w:rPr>`}${text}</w:r>`;
        if (!run.link) return xml;
        links.push(['hyperlink', run.link]);
        return `<w:hyperlink r:id="rId${links.length}">${xml}</w:hyperlink>`;
      })
      .join('');
  const paragraph = (items: Run[], style = '', extra = '') =>
    `<w:p><w:pPr>${style && `<w:pStyle w:val="${style}"/>`}${extra}</w:pPr>${line(items)}</w:p>`;

  const list = (token: Tokens.List, depth: number): string => {
    let number = 1;
    if (token.ordered) {
      starts.push(Number(token.start) || 1);
      number = starts.length + 1;
    }
    const place = `<w:numPr><w:ilvl w:val="${Math.min(depth, 8)}"/><w:numId w:val="${number}"/></w:numPr>`;
    return token.items
      .map((item) => {
        const box: Run[] = item.task
          ? [{ text: item.checked ? '☑ ' : '☐ ' }]
          : [];
        let first = true;
        return item.tokens
          .map((part) => {
            if (part.type === 'list')
              return list(part as Tokens.List, depth + 1);
            if (part.type === 'space' || part.type === 'checkbox') return '';
            if (!first || !/^(text|paragraph)$/.test(part.type))
              return block(part, depth + 1);
            first = false;
            return paragraph([...box, ...runs([part])], 'ListParagraph', place);
          })
          .join('');
      })
      .join('');
  };
  function block(token: Token, depth = 0): string {
    const indent = depth ? `<w:ind w:left="${depth * 360}"/>` : '';
    switch (token.type) {
      case 'space':
      case 'def':
        return '';
      case 'heading':
        return paragraph(runs(token.tokens), 'Heading' + token.depth);
      case 'code':
        return paragraph([{ text: token.text }], 'Code', indent);
      case 'hr':
        return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/></w:pBdr></w:pPr></w:p>';
      case 'blockquote':
        return (token.tokens ?? [])
          .map((part) =>
            part.type === 'paragraph'
              ? paragraph(runs(part.tokens), 'Quote')
              : block(part, depth + 1),
          )
          .join('');
      case 'list':
        return list(token as Tokens.List, depth);
      case 'table': {
        const { header, rows, align } = token as Tokens.Table;
        const row = (cells: Tokens.TableCell[], head: boolean) =>
          `<w:tr>${head ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells
            .map(
              (cell, i) =>
                `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : ''}</w:tcPr>${paragraph(
                  runs(cell.tokens).map((run) =>
                    head ? { ...run, bold: true } : run,
                  ),
                  'TableText',
                  align[i] ? `<w:jc w:val="${align[i]}"/>` : '',
                )}</w:tc>`,
            )
            .join('')}</w:tr>`;
        return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tblGrid>${'<w:gridCol/>'.repeat(header.length)}</w:tblGrid>${row(header, true)}${rows.map((cells) => row(cells, false)).join('')}</w:tbl><w:p/>`;
      }
      default:
        return paragraph(runs([token]), '', indent);
    }
  }
  const body = lexer(markdown)
    .map((token) => block(token))
    .join('');

  const space = 'xmlns:w="' + office + '/wordprocessingml/2006/main"';
  const levels = (format: (level: number) => string) =>
    Array.from(
      { length: 9 },
      (_, i) =>
        `<w:lvl w:ilvl="${i}"><w:start w:val="1"/>${format(i)}<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(i + 1) * 360}" w:hanging="360"/></w:pPr></w:lvl>`,
    ).join('');
  const heading = (level: number, size: number) =>
    `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="${level === 1 ? 0 : 260}" w:after="100"/><w:outlineLvl w:val="${level - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;
  const style = (id: string, name: string, look: string) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/>${look}</w:style>`;
  return pack(
    'word/document.xml',
    {
      'word/document.xml': `<w:document ${space} xmlns:r="${relation}"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1300" w:right="1300" w:bottom="1300" w:left="1300" w:header="700" w:footer="700" w:gutter="0"/></w:sectPr></w:body></w:document>`,
      'word/styles.xml': `<w:styles ${space}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>${[36, 28, 24, 22, 22, 22].map((size, i) => heading(i + 1, size)).join('')}${style('ListParagraph', 'List Paragraph', '<w:pPr><w:spacing w:after="60"/></w:pPr>')}${style('TableText', 'Table Text', '<w:pPr><w:spacing w:before="40" w:after="40" w:line="240" w:lineRule="auto"/></w:pPr>')}${style('Quote', 'Quote', '<w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="BFBFBF"/></w:pBdr><w:ind w:left="300"/></w:pPr><w:rPr><w:color w:val="595959"/></w:rPr>')}${style('Code', 'Code', '<w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F5F5F5"/><w:spacing w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/></w:rPr>')}<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`).join('')}</w:tblBorders></w:tblPr></w:style></w:styles>`,
      'word/numbering.xml': `<w:numbering ${space}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels((i) => `<w:numFmt w:val="bullet"/><w:lvlText w:val="${'•◦▪'[i % 3]}"/>`)}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels((i) => `<w:numFmt w:val="${['decimal', 'lowerLetter', 'lowerRoman'][i % 3]}"/><w:lvlText w:val="%${i + 1}."/>`)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${starts.map((start, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/>${Array.from({ length: 9 }, (_, level) => `<w:lvlOverride w:ilvl="${level}"><w:startOverride w:val="${level ? 1 : start}"/></w:lvlOverride>`).join('')}</w:num>`).join('')}</w:numbering>`,
      'word/_rels/document.xml.rels': relations(links),
    },
    {
      'word/document.xml': 'wordprocessingml.document.main',
      'word/styles.xml': 'wordprocessingml.styles',
      'word/numbering.xml': 'wordprocessingml.numbering',
    },
  );
}

export function parseCsv(text: string) {
  const first = text.slice(0, (text + '\n').indexOf('\n'));
  // Tabs and semicolons are also common, but only when there are no commas.
  const mark = first.includes(',')
    ? ','
    : first.includes('\t')
      ? '\t'
      : first.includes(';')
        ? ';'
        : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const letter = text[i];
    if (quoted) {
      if (letter !== '"') field += letter;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (letter === '"' && !field.trim()) {
      quoted = true;
      field = '';
    } else if (letter === mark) {
      row.push(field.trim());
      field = '';
    } else if (letter === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else if (letter !== '\r') field += letter;
  }
  if (field || row.length) rows.push([...row, field.trim()]);
  return rows.filter((cells) => cells.some(Boolean));
}
const sheetName = (title: string) => title.replace(/^sheet\s*\d*:\s*/i, '');
export type Sheet = { name: string; rows: string[][] };
/** Tables from Markdown, each on its own sheet, or else plain CSV. */
export function parseSheets(text: string): Sheet[] {
  const sheets: Sheet[] = [];
  let name = '';
  for (const token of lexer(text)) {
    if (token.type === 'heading') name = sheetName(plainText(token.tokens));
    if (token.type !== 'table') continue;
    const { header, rows } = token as Tokens.Table;
    sheets.push({
      name,
      rows: [header, ...rows].map((cells) =>
        cells.map((cell) => plainText(cell.tokens)),
      ),
    });
    name = '';
  }
  if (sheets.length) return sheets;
  // Without any columns it is ordinary text, not a table.
  if (!parseCsv(text).some((row) => row.length > 1)) return [];
  // CSV can also hold several sheets, each under a line such as "## Costs".
  const parts = text.split(/^#+[ \t]+(.+)$/m);
  if (parts[0].trim()) sheets.push({ name: '', rows: parseCsv(parts[0]) });
  for (let i = 1; i < parts.length; i += 2) {
    const rows = parseCsv(
      parts[i + 1].replace(/^\s*```\w*\n|\n```\s*$/g, '').trim(),
    );
    if (rows.length) sheets.push({ name: sheetName(parts[i]), rows });
  }
  return sheets;
}
export function toCsv(rows: string[][]) {
  return rows
    .map((row) =>
      row
        .map((value) =>
          /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value,
        )
        .join(','),
    )
    .join('\r\n');
}

/** Letters of a column: 0 is A, 26 is AA. */
function columnName(index: number): string {
  return (
    (index >= 26 ? columnName(Math.floor(index / 26) - 1) : '') +
    String.fromCharCode(65 + (index % 26))
  );
}
// Formats in the order of cellXfs below: normal, header, money, percent, whole
// numbers with separators.
const looks = { normal: 0, header: 1, money: 2, percent: 3, grouped: 4 };
/** Excel refuses a whole workbook over one formula it can't read. */
function isFormula(value: string) {
  if (!/^=./.test(value) || /WEBSERVICE|HYPERLINK|\[/i.test(value))
    return false;
  const bare = value
    .slice(1)
    .replace(/"[^"]*"/g, '1')
    .replace(/'[^']+'!/g, '');
  let depth = 0;
  for (const letter of bare) {
    if (letter === '(') depth++;
    if (letter === ')' && --depth < 0) return false;
  }
  return (
    !depth &&
    /^[\w$.:,()+\-*/^&=<>%! ]+$/.test(bare) &&
    !/[\w)%] +[\w(]|[+\-*/^&=<>,(!:] *$|\( *,|\) *\w/.test(bare)
  );
}
function excelCell(value: string, place: string, header: boolean) {
  const cell = (look: number, inner: string, type = '') =>
    `<c r="${place}" s="${look}"${type && ` t="${type}"`}>${inner}</c>`;
  if (!value) return header ? cell(looks.header, '') : '';
  if (!header) {
    // Let formulas calculate, except ones that could reach outside the file.
    if (isFormula(value))
      return cell(looks.normal, `<f>${escapeXml(value.slice(1))}</f>`);
    const match =
      /^(-?)(\$?)(-?)((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(%?)$/.exec(
        value,
      );
    // Codes such as 007, and very long numbers, must keep every digit.
    if (match && !/^0\d/.test(match[4]) && match[4].length <= 18) {
      const [, minus, money, inner, digits, percent] = match;
      let number = Number(digits.replaceAll(',', ''));
      if (minus || inner) number = -number;
      const exact = digits.replace(/\D/g, '').length <= 15;
      if (exact)
        return cell(
          money
            ? looks.money
            : percent
              ? looks.percent
              : digits.includes(',')
                ? looks.grouped
                : looks.normal,
          `<v>${percent ? number / 100 : number}</v>`,
        );
    }
  }
  return cell(
    header ? looks.header : looks.normal,
    `<is><t xml:space="preserve">${escapeXml(value)}</t></is>`,
    'inlineStr',
  );
}
export function makeExcel(sheets: Sheet[]) {
  const space = `xmlns="${office}/spreadsheetml/2006/main"`;
  const names = new Set<string>();
  const titles = sheets.map(({ name }, index) => {
    // Excel refuses these characters, long names and duplicates.
    const base =
      name
        .replace(/[[\]:*?/\\]/g, ' ')
        .replace(/^'+|'+$/g, '')
        .trim()
        .slice(0, 31) || 'Sheet' + (index + 1);
    let title = base;
    for (let n = 2; names.has(title.toLowerCase()); n++)
      title = base.slice(0, 27) + ' ' + n;
    names.add(title.toLowerCase());
    return title;
  });
  const parts: Record<string, string> = {
    'xl/workbook.xml': `<workbook ${space} xmlns:r="${relation}"><bookViews><workbookView/></bookViews><sheets>${titles.map((title, i) => `<sheet name="${escapeXml(title)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': relations([
      ...sheets.map((_, i): [string, string] => [
        'worksheet',
        `worksheets/sheet${i + 1}.xml`,
      ]),
      ['styles', 'styles.xml'],
    ]),
    'xl/styles.xml': `<styleSheet ${space}><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf xfId="0" numFmtId="164" applyNumberFormat="1"/><xf xfId="0" numFmtId="10" applyNumberFormat="1"/><xf xfId="0" numFmtId="4" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  };
  const types: Record<string, string> = {
    'xl/workbook.xml': 'spreadsheetml.sheet.main',
    'xl/styles.xml': 'spreadsheetml.styles',
  };
  sheets.forEach(({ rows }, index) => {
    const width = Math.max(1, ...rows.map((row) => row.length));
    const columns = Array.from({ length: width }, (_, i) => {
      const longest = Math.max(...rows.map((row) => (row[i] ?? '').length));
      return `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, Math.max(9, longest + 3))}" customWidth="1"/>`;
    });
    const name = `xl/worksheets/sheet${index + 1}.xml`;
    types[name] = 'spreadsheetml.worksheet';
    parts[name] =
      `<worksheet ${space}><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns.join('')}</cols><sheetData>${rows
        .map(
          (row, r) =>
            `<row r="${r + 1}">${row.map((value, c) => excelCell(value, columnName(c) + (r + 1), r === 0)).join('')}</row>`,
        )
        .join('')}</sheetData></worksheet>`;
  });
  return pack('xl/workbook.xml', parts, types);
}

type Slide = { title: string; lines: { runs: Run[]; depth: number }[] };
/** A heading or a line of dashes starts the next slide. */
function parseSlides(markdown: string) {
  const slides: Slide[] = [];
  let slide: Slide | undefined;
  const add = (items: Run[], depth = 0) => {
    if (!slide) slides.push((slide = { title: '', lines: [] }));
    slide.lines.push({ runs: items, depth });
  };
  const list = (token: Tokens.List, depth: number) => {
    token.items.forEach((item, index) => {
      const number = token.ordered
        ? `${(Number(token.start) || 1) + index}. `
        : '';
      const text = item.tokens.filter((part) => part.type !== 'list');
      add([{ text: number }, ...runs(text)], depth);
      for (const part of item.tokens)
        if (part.type === 'list') list(part as Tokens.List, depth + 1);
    });
  };
  for (const token of lexer(markdown)) {
    if (token.type === 'hr') slide = undefined;
    else if (token.type === 'heading' && (token.depth < 3 || !slide)) {
      slides.push((slide = { title: plainText(token.tokens), lines: [] }));
    } else if (token.type === 'heading')
      add(runs(token.tokens).map((run) => ({ ...run, bold: true })));
    else if (token.type === 'list') list(token as Tokens.List, 0);
    else if (token.type === 'table') {
      const { header, rows } = token as Tokens.Table;
      for (const cells of [header, ...rows])
        add([
          { text: cells.map((cell) => plainText(cell.tokens)).join('  |  ') },
        ]);
    } else if (token.type === 'code')
      for (const text of token.text.split('\n')) add([{ text, code: true }]);
    else if (token.type === 'blockquote') add(runs(token.tokens));
    else if (token.type !== 'space') add(runs([token]));
  }
  return slides.length ? slides : [{ title: '', lines: [] }];
}
export function makeSlides(markdown: string) {
  const slides = parseSlides(markdown);
  const spaces = `xmlns:a="${office}/drawingml/2006/main" xmlns:r="${relation}" xmlns:p="${office}/presentationml/2006/main"`;
  const group =
    '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
  // The page is 13.33 by 7.5 inches; sizes are in 914400ths of an inch.
  const box = (
    id: number,
    type: string,
    [x, y, w, h]: number[],
    text: string,
    anchor = 't',
  ) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${type} ${id}"/><p:cNvSpPr/><p:nvPr><p:ph type="${type}"${type === 'body' ? ' idx="1"' : ''}/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${text || '<a:p/>'}</p:txBody></p:sp>`;
  const words = (items: Run[], size: number) =>
    items
      .filter((run) => run.text)
      .map(
        (run) =>
          `<a:r><a:rPr lang="en-US" sz="${size}"${run.bold ? ' b="1"' : ''}${run.italic ? ' i="1"' : ''}>${run.code ? '<a:latin typeface="Consolas"/>' : ''}</a:rPr><a:t>${escapeXml(run.text.replaceAll('\n', ' '))}</a:t></a:r>`,
      )
      .join('');
  const page = (slide: Slide, index: number) => {
    const opening = !index && slide.lines.length <= 2;
    // Shrink the text on busy slides so that it still fits.
    const load = slide.lines.reduce(
      (sum, line) =>
        sum +
        Math.max(1, line.runs.reduce((n, run) => n + run.text.length, 0) / 75),
      0,
    );
    const size = load > 16 ? 1200 : load > 11 ? 1600 : load > 7 ? 2000 : 2400;
    const title = `<a:p><a:pPr algn="l"/>${words([{ text: slide.title, bold: true }], opening ? 4800 : 3400)}</a:p>`;
    const body = slide.lines
      .map(({ runs: items, depth }) => {
        const numbered = /^\d+\. $/.test(items[0]?.text ?? '');
        const bullet =
          opening || numbered ? '<a:buNone/>' : '<a:buChar char="•"/>';
        const left =
          opening || numbered ? depth * 342900 : (depth + 1) * 342900;
        return `<a:p><a:pPr marL="${left}" indent="${opening || numbered ? 0 : -342900}" lvl="${Math.min(depth, 8)}"><a:spcBef><a:spcPts val="800"/></a:spcBef>${bullet}</a:pPr>${words(items, size - depth * 200)}</a:p>`;
      })
      .join('');
    const accent = (y: number) =>
      `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Accent"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${opening ? 991440 : 791440}" y="${y}"/><a:ext cx="${opening ? 1400000 : 800000}" cy="45720"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent1"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>`;
    const shapes = opening
      ? accent(3660000) +
        box(2, 'title', [900000, 1900000, 10400000, 1700000], title, 'b') +
        box(3, 'body', [900000, 3750000, 10400000, 1500000], body)
      : accent(1400000) +
        box(2, 'title', [700000, 420000, 10800000, 1000000], title, 'ctr') +
        box(3, 'body', [700000, 1550000, 10800000, 4750000], body);
    return `<p:sld ${spaces}><p:cSld><p:spTree>${group}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  };
  const color = (name: string, value: string) =>
    `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`;
  const font = (face: string) =>
    `<a:latin typeface="${face}"/><a:ea typeface=""/><a:cs typeface=""/>`;
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const parts: Record<string, string> = {
    'ppt/presentation.xml': `<p:presentation ${spaces}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': relations([
      ['slideMaster', 'slideMasters/slideMaster1.xml'],
      ...slides.map((_, i): [string, string] => [
        'slide',
        `slides/slide${i + 1}.xml`,
      ]),
      ['theme', 'theme/theme1.xml'],
    ]),
    'ppt/slideMasters/slideMaster1.xml': `<p:sldMaster ${spaces}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${group}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': relations([
      ['slideLayout', '../slideLayouts/slideLayout1.xml'],
      ['theme', '../theme/theme1.xml'],
    ]),
    'ppt/slideLayouts/slideLayout1.xml': `<p:sldLayout ${spaces} type="obj"><p:cSld name="Title and Content"><p:spTree>${group}${box(2, 'title', [700000, 420000, 10800000, 1000000], '', 'ctr')}${box(3, 'body', [700000, 1550000, 10800000, 4750000], '')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': relations([
      ['slideMaster', '../slideMasters/slideMaster1.xml'],
    ]),
    'ppt/theme/theme1.xml': `<a:theme xmlns:a="${office}/drawingml/2006/main" name="Unison"><a:themeElements><a:clrScheme name="Unison">${color('dk1', '1F1F1F')}${color('lt1', 'FFFFFF')}${color('dk2', '3B3B3B')}${color('lt2', 'F2F2F0')}${color('accent1', '2F6FDE')}${color('accent2', 'E07A3F')}${color('accent3', '3E9B6E')}${color('accent4', 'C9A227')}${color('accent5', '7A5CC4')}${color('accent6', 'C44C5E')}${color('hlink', '0563C1')}${color('folHlink', '7A5CC4')}</a:clrScheme><a:fontScheme name="Unison"><a:majorFont>${font('Calibri')}</a:majorFont><a:minorFont>${font('Calibri')}</a:minorFont></a:fontScheme><a:fmtScheme name="Unison"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${`<a:ln w="9525">${fill}</a:ln>`.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`,
  };
  const types: Record<string, string> = {
    'ppt/presentation.xml': 'presentationml.presentation.main',
    'ppt/slideMasters/slideMaster1.xml': 'presentationml.slideMaster',
    'ppt/slideLayouts/slideLayout1.xml': 'presentationml.slideLayout',
    'ppt/theme/theme1.xml': 'theme',
  };
  slides.forEach((slide, i) => {
    const name = `ppt/slides/slide${i + 1}.xml`;
    parts[name] = page(slide, i);
    parts[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = relations([
      ['slideLayout', '../slideLayouts/slideLayout1.xml'],
    ]);
    types[name] = 'presentationml.slide';
  });
  return pack('ppt/presentation.xml', parts, types);
}
