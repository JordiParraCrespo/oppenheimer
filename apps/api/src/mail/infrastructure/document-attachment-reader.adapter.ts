import { Injectable } from '@nestjs/common';
import { storableText } from '@oppenheimer/backend-core';
import {
  BOT_IMAGE_MIME_TYPES,
  firstBetween,
  replaceThrough,
  textsBetween,
  throughLast,
} from '@oppenheimer/shared';
import {
  ATTACHMENT_TEXT_MAX,
  type AttachmentReaderPort,
  type AttachmentReading,
} from './attachment-reader.port';
import { htmlToText } from './gmail-message.util';
import { OfficeArchive } from './office-archive.util';

/** The most pages of a PDF read for text. */
const PDF_PAGES_MAX = 50;

/** The most the files read inside an Office document may unpack to, together: a zip bomb stops here. */
const UNPACKED_MAX_BYTES = 40 * 1024 * 1024;

/**
 * How much text is rewritten at a time. Rewriting keeps a record of each match,
 * many times its size, until it is done.
 */
const BLOCK_LENGTH = 250_000;

/** What stands where a file inside an Office document was too big to open, for the bot to read. */
const LEFT_OUT = '(left out: too big to open)';

const TEXT_EXTENSIONS = new Set([
  'txt',
  'csv',
  'tsv',
  'md',
  'json',
  'xml',
  'yaml',
  'yml',
  'log',
  'ics',
  'vcf',
  'eml',
]);

/**
 * `unpdf` is ESM-only and the API compiles to CommonJS, whose module resolution
 * cannot read its types: it is loaded by name, which Node 22 resolves from
 * CommonJS and Vitest from ESM, and typed by the part this adapter calls.
 */
const UNPDF = 'unpdf';

/** The part of `unpdf` this adapter calls. */
interface Unpdf {
  getDocumentProxy(data: Uint8Array): Promise<{ numPages: number }>;
  extractText(
    pdf: unknown,
    options: { mergePages: false },
  ): Promise<{ totalPages: number; text: string[] }>;
}

/**
 * Attachments as text, with no network and no process: `unpdf` (pdf.js) for
 * PDFs, Node's zlib to open Word, Excel and PowerPoint files and read their
 * XML, and the bytes themselves for text. A file the bot cannot read says why.
 */
@Injectable()
export class DocumentAttachmentReaderAdapter implements AttachmentReaderPort {
  async read(file: {
    filename: string;
    mimeType: string;
    bytes: Buffer;
  }): Promise<AttachmentReading> {
    const mimeType = file.mimeType.toLowerCase();
    const extension = file.filename.toLowerCase().split('.').pop() ?? '';
    try {
      const imageType = BOT_IMAGE_MIME_TYPES.find((type) => type === mimeType);
      if (imageType) return { kind: 'image', mimeType: imageType };
      if (mimeType === 'application/pdf' || extension === 'pdf') {
        return await this.pdf(file.bytes);
      }
      if (extension === 'docx')
        return read('Word document', docxText(new OfficeArchive(file.bytes, UNPACKED_MAX_BYTES)));
      if (extension === 'xlsx')
        return read(
          'spreadsheet, as CSV per sheet',
          xlsxText(new OfficeArchive(file.bytes, UNPACKED_MAX_BYTES)),
        );
      if (extension === 'pptx')
        return read('slides', pptxText(new OfficeArchive(file.bytes, UNPACKED_MAX_BYTES)));
      if (mimeType === 'text/html' || extension === 'html' || extension === 'htm') {
        return fitted('HTML, as text', htmlToText(file.bytes.toString('utf8')));
      }
      if (mimeType.startsWith('text/') || TEXT_EXTENSIONS.has(extension)) {
        return fitted('text', file.bytes.toString('utf8'));
      }
    } catch {
      return {
        kind: 'unreadable',
        reason: 'The file could not be read; it may be damaged.',
        why: 'damaged',
      };
    }
    const type = file.mimeType || extension;
    return {
      kind: 'unreadable',
      reason: `Files of type ${type || 'unknown'} are not opened; only its name and size are known.`,
      ...(type ? { why: 'type', type } : { why: 'untyped' }),
    };
  }

  private async pdf(bytes: Buffer): Promise<AttachmentReading> {
    const unpdf = (await import(UNPDF)) as Unpdf;
    const document = await unpdf.getDocumentProxy(new Uint8Array(bytes));
    const { totalPages, text } = await unpdf.extractText(document, { mergePages: false });
    const pages = text.slice(0, PDF_PAGES_MAX);
    if (!pages.some((page) => page.trim())) {
      return {
        kind: 'unreadable',
        reason: `The PDF has ${totalPages} page(s) and no text layer: it is a scan, which is not read in this version.`,
        why: 'scan',
      };
    }
    const body = pages
      .map((page, index) => `--- Page ${index + 1} ---\n${page.trim()}`)
      .join('\n\n');
    const reading = fitted(`PDF, ${totalPages} page(s)`, body);
    return totalPages > PDF_PAGES_MAX && reading.kind === 'text'
      ? { ...reading, truncated: true }
      : reading;
  }
}

/**
 * `text` cut to what a bot reads, without what Postgres cannot store: a PDF's
 * font can map a glyph to NUL, the cut can split a surrogate pair, and the
 * result is stored with the bot's turn.
 */
function fitted(format: string, text: string): AttachmentReading {
  const clean = unixBreaks(text).trim();
  return {
    kind: 'text',
    format,
    text: storableText(clean.slice(0, ATTACHMENT_TEXT_MAX)),
    truncated: clean.length > ATTACHMENT_TEXT_MAX,
  };
}

function unixBreaks(text: string): string {
  return inBlocks(
    text,
    (block) => swapped(block, '\r\n', '\n'),
    (before, after) => before === '\r' && after === '\n',
  );
}

/** `what` changed for `to`, all through. `replace` answers a chain of pieces, far larger than its text. */
function swapped(text: string, what: string | RegExp, to: string): string {
  return text.split(what).join(to);
}

/**
 * `text` rewritten a block at a time. `staysWith` says of two characters in a
 * row that a block may not end between them: what is looked for can hold both.
 */
function inBlocks(
  text: string,
  rewrite: (block: string) => string,
  staysWith: (before: string, after: string) => boolean = () => false,
): string {
  const blocks: string[] = [];
  for (let start = 0; start < text.length; ) {
    let end = start + BLOCK_LENGTH;
    while (end < text.length && staysWith(text[end - 1], text[end])) end += 1;
    blocks.push(rewrite(text.slice(start, end)));
    start = end;
  }
  return blocks.join('');
}

/** What came out of an Office file, and whether something in it was left out. */
interface OfficeText {
  text: string;
  partial: boolean;
}

/** An Office file's text as a reading, which says so when a part was left out. */
function read(format: string, { text, partial }: OfficeText): AttachmentReading {
  const reading = fitted(format, text);
  return partial && reading.kind === 'text' ? { ...reading, truncated: true } : reading;
}

/**
 * Pieces put together up to what a bot reads of an attachment. A cell can name
 * the same long text a hundred thousand times, so what is past that is not
 * built. Blank pieces wait for words after them: a sheet can end in thousands
 * of empty rows, and those are not more to read.
 */
class CappedText {
  private text = '';
  private blanks = '';
  private left = ATTACHMENT_TEXT_MAX;
  isPartial = false;

  /** `isBlank` is given for a cell, which knows it: a string that many cells name is read once. */
  add(piece: string, isBlank = !piece.trim()): void {
    if (isBlank) {
      if (this.blanks.length <= this.left) this.blanks += piece;
      return;
    }
    const added = this.blanks + piece;
    this.blanks = '';
    if (added.trimEnd().length > this.left) this.isPartial = true;
    this.text += added.slice(0, this.left);
    this.left = Math.max(0, this.left - added.length);
  }

  /** A part of the document that could not be opened, said in its place. */
  addLeftOut(): void {
    this.add(LEFT_OUT);
    this.isPartial = true;
  }

  get isFull(): boolean {
    return this.isPartial && this.left === 0;
  }

  read(): OfficeText {
    return { text: this.text, partial: this.isPartial };
  }
}

function docxText(archive: OfficeArchive): OfficeText {
  const xml = archive.textOf('word/document.xml');
  if (xml === null) return { text: LEFT_OUT, partial: true };
  const text = xmlText(
    xml
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<w:br\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n'),
  );
  return { text, partial: false };
}

function pptxText(archive: OfficeArchive): OfficeText {
  const slides = new CappedText();
  for (const [index, { name, number }] of numbered(archive, SLIDE_FILE).entries()) {
    if (slides.isFull) break;
    slides.add(`${index > 0 ? '\n\n' : ''}--- Slide ${number} ---\n`);
    const xml = archive.textOf(name);
    if (xml === null) slides.addLeftOut();
    else slides.add(unixBreaks(xmlText([...textsBetween(xml, '<a:t>', '</a:t>')].join(' '))));
  }
  return slides.read();
}

/** The files of a document's slides and sheets, each with its number. */
const SLIDE_FILE = /^ppt\/slides\/slide(\d+)\.xml$/;
const SHEET_FILE = /^xl\/worksheets\/sheet(\d+)\.xml$/;

/** The document's files that `pattern` names, by the number it reads in the name. */
function numbered(archive: OfficeArchive, pattern: RegExp): { name: string; number: number }[] {
  return archive.names
    .flatMap((name) => {
      const match = pattern.exec(name);
      return match ? [{ name, number: Number(match[1]) }] : [];
    })
    .sort((a, b) => a.number - b.number);
}

/** What a cell adds to its row. */
interface CsvCell {
  text: string;
  isBlank: boolean;
}

/** The strings a workbook's cells name by number, each read once, when a cell first names it. */
class SharedStrings {
  private readonly raw: string[] | null;
  private readonly known = new Map<number, CsvCell>();
  /** A cell named a string of a table that was too big to open. */
  isMissed = false;

  /** `xml` is `null` when the strings were too big to open. */
  constructor(xml: string | null) {
    this.raw = xml === null ? null : [...textsBetween(xml, '<si>', '</si>')];
  }

  at(index: number): CsvCell {
    if (!this.raw) {
      this.isMissed = true;
      return csvCell(LEFT_OUT);
    }
    const known = this.known.get(index);
    if (known) return known;
    const cell = csvCell(xmlText(this.raw[index] ?? ''));
    this.known.set(index, cell);
    return cell;
  }
}

/** Each sheet as CSV, in workbook order: shared strings resolved, inline strings and numbers as written. */
function xlsxText(archive: OfficeArchive): OfficeText {
  // What the cells point at is opened before the sheets, which have what is left.
  const workbook = archive.textOf('xl/workbook.xml') ?? '';
  const names = Array.from(workbook.matchAll(/<sheet\b[^<>]*\bname="([^"]*)"/g), (match) =>
    decodeXml(match[1]),
  );
  const shared = new SharedStrings(archive.textOf('xl/sharedStrings.xml'));
  const csv = new CappedText();
  for (const [index, { name }] of numbered(archive, SHEET_FILE).entries()) {
    if (csv.isFull) break;
    csv.add(`${index > 0 ? '\n\n' : ''}--- Sheet ${names[index] ?? index + 1} ---\n`);
    const xml = archive.textOf(name);
    if (xml === null) csv.addLeftOut();
    else addRows(csv, xml, shared);
  }
  const { text, partial } = csv.read();
  return { text, partial: partial || shared.isMissed };
}

function addRows(csv: CappedText, sheet: string, shared: SharedStrings): void {
  let rowBreak = '';
  for (const row of throughLast(sheet, '</row>').matchAll(/<row\b[^<>]*>([\s\S]*?)<\/row>/g)) {
    csv.add(rowBreak);
    rowBreak = '\n';
    let isFirst = true;
    for (const { attributes, inner } of cellsOf(row[1])) {
      if (csv.isFull) return;
      if (!isFirst) csv.add(',');
      isFirst = false;
      const { text, isBlank } = cellOf(attributes, inner, shared);
      csv.add(text, isBlank);
    }
  }
}

/** A row's cells in order: all of them through the last `</c>`, then the self-closed ones after it. */
function* cellsOf(row: string): Generator<{ attributes: string; inner: string }> {
  const closed = throughLast(row, '</c>');
  for (const cell of closed.matchAll(/<c\b([^<>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    yield { attributes: cell[1], inner: cell[2] ?? '' };
  }
  for (const cell of row.slice(closed.length).matchAll(/<c\b([^<>]*)\/>/g)) {
    yield { attributes: cell[1], inner: '' };
  }
}

function cellOf(attributes: string, inner: string, shared: SharedStrings): CsvCell {
  const type = /\bt="([^"]*)"/.exec(attributes)?.[1];
  if (type === 'inlineStr') return csvCell(xmlText(firstBetween(inner, '<is>', '</is>')));
  const value = firstBetween(inner, '<v>', '</v>');
  return type === 's' ? shared.at(Number(value)) : csvCell(decodeXml(value));
}

function csvCell(value: string): CsvCell {
  const text = unixBreaks(
    /[",\n]/.test(value) ? `"${inBlocks(value, (block) => swapped(block, '"', '""'))}"` : value,
  );
  return { text, isBlank: !text.trim() };
}

function xmlText(xml: string): string {
  const words = decodeXml(replaceThrough(xml, '>', /<[^>]+>/g, ''));
  const trimmed = inBlocks(
    words,
    (block) => swapped(block, /(?<![ \t])[ \t]+\n/, '\n'),
    (before, after) => /[ \t]/.test(before) && /[ \t\n]/.test(after),
  );
  return inBlocks(
    trimmed,
    (block) => swapped(block, /\n{3,}/, '\n\n'),
    (before, after) => before === '\n' && after === '\n',
  );
}

function decodeXml(text: string): string {
  return inBlocks(
    text,
    decodeEntities,
    (before, after) => /[&#a-z\d]/i.test(before) && /[#a-z\d;]/i.test(after),
  );
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => {
      const point = Number(code);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : ' ';
    })
    .replace(/&amp;/g, '&');
}
