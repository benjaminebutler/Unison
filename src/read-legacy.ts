// Old formats mark cells, fields and lines with control characters.
/* oxlint-disable no-control-regex */
// Office files from before 2007 are small file systems holding named streams.
const damaged = () => new Error('it is damaged');
const locked = () => new Error('it is protected with a password');
const western = new TextDecoder('windows-1252');
const wide = new TextDecoder('utf-16le');

function streams(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u32 = (at: number) => view.getUint32(at, true);
  const size = 1 << view.getUint16(30, true);
  const miniSize = 1 << view.getUint16(32, true);
  const sector = (n: number) => data.subarray((n + 1) * size, (n + 2) * size);
  const numbers = (part: Uint8Array) =>
    Array.from({ length: part.length >> 2 }, (_, i) =>
      new DataView(part.buffer, part.byteOffset).getUint32(i * 4, true),
    );
  // The table of which sector follows which is itself spread over sectors.
  const tables = Array.from({ length: 109 }, (_, i) => u32(76 + i * 4));
  let more = u32(68);
  for (let n = u32(72); n > 0 && more < 0xfffffffa; n--) {
    const list = numbers(sector(more));
    more = list.pop() ?? 0xfffffffe;
    tables.push(...list);
  }
  const next = tables
    .filter((n) => n < 0xfffffffa)
    .flatMap((n) => numbers(sector(n)));
  const chain = (
    start: number,
    follow: number[],
    piece: (n: number) => Uint8Array,
  ) => {
    const parts: Uint8Array[] = [];
    let total = 0;
    for (let n = start; n < 0xfffffffa; n = follow[n] ?? 0xfffffffe) {
      // A damaged file can point back to itself.
      if (parts.length > follow.length) throw damaged();
      parts.push(piece(n));
      total += parts.at(-1)!.length;
    }
    const joined = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
      joined.set(part, at);
      at += part.length;
    }
    return joined;
  };
  const folder = chain(u32(48), next, sector);
  const found = new Map<string, Uint8Array>();
  const miniNext = numbers(chain(u32(60), next, sector));
  let mini = new Uint8Array();
  for (let at = 0; at + 128 <= folder.length; at += 128) {
    const entry = new DataView(folder.buffer, at, 128);
    const kind = entry.getUint8(66);
    const start = entry.getUint32(116, true);
    const length = entry.getUint32(120, true);
    if (kind === 5) mini = chain(start, next, sector);
    if (kind !== 2) continue;
    const name = wide.decode(
      folder.subarray(at, at + Math.max(0, entry.getUint16(64, true) - 2)),
    );
    found.set(
      name,
      (length < u32(56)
        ? chain(start, miniNext, (n) =>
            mini.subarray(n * miniSize, (n + 1) * miniSize),
          )
        : chain(start, next, sector)
      ).subarray(0, length),
    );
  }
  return found;
}
function viewOf(data: Uint8Array) {
  return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

function readDoc(main: Uint8Array, files: Map<string, Uint8Array>) {
  const head = viewOf(main);
  const flags = head.getUint16(10, true);
  if (flags & 0x100) throw locked();
  const table = files.get(flags & 0x200 ? '1Table' : '0Table');
  if (!table) throw damaged();
  const pieces = viewOf(table);
  let at = head.getUint32(0x1a2, true);
  const end = at + head.getUint32(0x1a6, true);
  while (at < end && table[at] === 1) at += 3 + pieces.getUint16(at + 1, true);
  if (table[at] !== 2) throw damaged();
  const count = (pieces.getUint32(at + 1, true) - 4) / 12;
  at += 5;
  let text = '';
  for (let i = 0; i < count; i++) {
    const length =
      pieces.getUint32(at + (i + 1) * 4, true) -
      pieces.getUint32(at + i * 4, true);
    const place = pieces.getUint32(at + (count + 1) * 4 + i * 8 + 2, true);
    const from = place & 0x3fffffff;
    text +=
      place & 0x40000000
        ? western.decode(main.subarray(from / 2, from / 2 + length))
        : wide.decode(main.subarray(from, from + length * 2));
  }
  return (
    text
      .slice(0, head.getUint32(0x4c, true))
      // Fields hold an instruction, then the text that is shown.
      .replace(/\x13[^\x13-\x15]*(?:\x14([^\x13-\x15]*))?\x15/g, '$1')
      .replace(/\x07\x07/g, '\n')
      .replace(/\x07/g, '\t')
      .replace(/[\r\x0b\x0c]/g, '\n')
      .replace(/[\x00-\x08\x0e-\x1f]/g, '')
  );
}

/** Reads text that may continue in the next record, as shared strings do. */
class Records {
  private part = 0;
  private at = 0;
  constructor(private parts: Uint8Array[]) {}
  private byte(): number {
    while (this.at >= this.parts[this.part].length) {
      if (++this.part >= this.parts.length) throw damaged();
      this.at = 0;
    }
    return this.parts[this.part][this.at++];
  }
  number(size: number) {
    let value = 0;
    for (let i = 0; i < size; i++) value += this.byte() * 2 ** (i * 8);
    return value;
  }
  text() {
    const length = this.number(2);
    let flags = this.number(1);
    const looks = flags & 8 ? this.number(2) : 0;
    const extra = flags & 4 ? this.number(4) : 0;
    let text = '';
    for (let i = 0; i < length; i++) {
      // Each continued record says again how its letters are stored.
      if (this.at >= this.parts[this.part].length) flags = this.byte();
      text += String.fromCharCode(this.number(flags & 1 ? 2 : 1));
    }
    for (let i = 0; i < looks * 4 + extra; i++) this.byte();
    return text;
  }
}
export type OldSheet = { name: string; rows: (string | number)[][] };
function readXls(
  book: Uint8Array,
  date: (value: number, from1904: boolean) => string,
) {
  const view = viewOf(book);
  const sheets: (OldSheet & { at: number })[] = [];
  const formats: number[] = [];
  const dates = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
  let strings: string[] = [];
  let from1904 = false;
  let sheet: OldSheet | undefined;
  let waiting: ((text: string) => void) | undefined;
  const put = (row: number, column: number, value: string | number) => {
    if (!sheet) return;
    const cells = (sheet.rows[row] ??= []);
    while (cells.length < column) cells.push('');
    cells[column] = value;
  };
  const show = (value: number, look: number) =>
    dates.has(formats[look]) ? date(value, from1904) : value;
  const packed = (value: number) => {
    let number: number;
    if (value & 2) number = value >> 2;
    else {
      const bits = new DataView(new ArrayBuffer(8));
      bits.setInt32(0, value & ~3);
      number = bits.getFloat64(0);
    }
    return value & 1 ? number / 100 : number;
  };
  for (let at = 0; at + 4 <= book.length;) {
    const type = view.getUint16(at, true);
    const length = view.getUint16(at + 2, true);
    const from = at + 4;
    const part = book.subarray(from, from + length);
    const u16 = (offset: number) => view.getUint16(from + offset, true);
    if (type === 0x809) sheet = sheets.find((item) => item.at === at);
    at = from + length;
    if (type === 0x2f) throw locked();
    else if (type === 0x85) {
      const letters = part.subarray(8);
      sheets.push({
        at: view.getUint32(from, true),
        name: (part[7] & 1 ? wide : western).decode(
          letters.subarray(0, part[6] * (part[7] & 1 ? 2 : 1)),
        ),
        rows: [],
      });
    } else if (type === 0x22) from1904 = u16(0) === 1;
    else if (type === 0xe0) formats.push(u16(2));
    else if (type === 0x41e) {
      const code = new Records([part.subarray(2)])
        .text()
        .replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
      if (/[dmyhs]/i.test(code)) dates.add(u16(0));
    } else if (type === 0xfc) {
      const parts = [part];
      while (at + 4 <= book.length && view.getUint16(at, true) === 0x3c) {
        const size = view.getUint16(at + 2, true);
        parts.push(book.subarray(at + 4, at + 4 + size));
        at += 4 + size;
      }
      const records = new Records(parts);
      records.number(4);
      const count = records.number(4);
      strings = [];
      for (let i = 0; i < count; i++) strings.push(records.text());
    } else if (type === 0xfd)
      put(u16(0), u16(2), strings[view.getUint32(from + 6, true)] ?? '');
    else if (type === 0x204)
      put(u16(0), u16(2), new Records([part.subarray(6)]).text());
    else if (type === 0x203)
      put(u16(0), u16(2), show(view.getFloat64(from + 6, true), u16(4)));
    else if (type === 0x27e)
      put(u16(0), u16(2), show(packed(view.getInt32(from + 6, true)), u16(4)));
    else if (type === 0xbd)
      for (let i = 0; i * 6 + 10 <= length; i++)
        put(
          u16(0),
          u16(2) + i,
          show(packed(view.getInt32(from + 6 + i * 6, true)), u16(4 + i * 6)),
        );
    else if (type === 0x205)
      put(u16(0), u16(2), part[7] ? '#ERROR' : part[6] ? 'TRUE' : 'FALSE');
    else if (type === 6) {
      const row = u16(0);
      const column = u16(2);
      if (u16(12) !== 0xffff)
        put(row, column, show(view.getFloat64(from + 6, true), u16(4)));
      else if (part[6] === 0) waiting = (text) => put(row, column, text);
      else if (part[6] === 1) put(row, column, part[8] ? 'TRUE' : 'FALSE');
      else if (part[6] === 2) put(row, column, '#ERROR');
    } else if (type === 0x207) {
      waiting?.(new Records([part]).text());
      waiting = undefined;
    }
  }
  return sheets;
}

function readPpt(data: Uint8Array) {
  const view = viewOf(data);
  const lines: string[] = [];
  const walk = (at: number, end: number) => {
    while (at + 8 <= end) {
      const head = view.getUint16(at, true);
      const type = view.getUint16(at + 2, true);
      const from = at + 8;
      const to = Math.min(end, from + view.getUint32(at + 4, true));
      at = to;
      // Leave out the prompts of master slides, such as "Click to edit".
      if (type === 0x3f8 || (type === 0xff0 && head >> 4 === 1)) continue;
      if ((head & 15) === 15) walk(from, to);
      else if (type === 0xfa0 || type === 0xfa8) {
        const text = (type === 0xfa0 ? wide : western)
          .decode(data.subarray(from, to))
          .replace(/[\r\x0b]/g, '\n')
          .trim();
        // Text can be stored both in the outline and on its slide.
        if (text && text !== '*' && !lines.includes(text)) lines.push(text);
      }
    }
  };
  walk(0, data.length);
  return lines.join('\n\n');
}

/** Text of a .doc or .ppt file, or the sheets of an .xls file. */
export function readLegacy(
  data: Uint8Array,
  date: (value: number, from1904: boolean) => string,
): string | OldSheet[] {
  let files: Map<string, Uint8Array>;
  try {
    files = streams(data);
  } catch {
    throw damaged();
  }
  if (files.has('EncryptedPackage')) throw locked();
  const word = files.get('WordDocument');
  const book = files.get('Workbook');
  const slides = files.get('PowerPoint Document');
  try {
    if (word) return readDoc(word, files);
    if (book) return readXls(book, date);
    if (slides) return readPpt(slides);
  } catch (error) {
    // Reading past the end means the file isn't what it says it is.
    throw error instanceof RangeError ? damaged() : error;
  }
  throw new Error('this type can’t be read');
}
