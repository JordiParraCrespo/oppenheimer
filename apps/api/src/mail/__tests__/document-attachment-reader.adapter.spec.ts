import { strToU8, zipSync } from 'fflate';
import { ATTACHMENT_TEXT_MAX } from '../infrastructure/attachment-reader.port';
import {
  BLOCK_LENGTH,
  DocumentAttachmentReaderAdapter,
} from '../infrastructure/document-attachment-reader.adapter';

/**
 * What a bot can take from an attachment:
 * the files people mail each other (an invoice PDF, a spreadsheet, a Word
 * document) read as text from real bytes built here, images handed back as
 * images, and anything else named and left closed, never run or unpacked.
 */

const reader = new DocumentAttachmentReaderAdapter();

function office(files: Record<string, string>): Buffer {
  return Buffer.from(
    zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xml)]))),
  );
}

/** The archive with each file named in `sizes` listed as unpacking to that many bytes, which is what a reader goes by. */
function listedAs(archive: Buffer, sizes: Record<string, number>): Buffer {
  for (const [name, bytes] of Object.entries(sizes)) {
    const nameInDirectory = archive.lastIndexOf(name);
    archive.writeUInt32LE(bytes, nameInDirectory - 22);
  }
  return archive;
}

/** Far over what these readings take, and far under what reading the text again from every tag takes. */
const QUICK_MS = 1_500;

function spreadsheet(rows: string, sharedStrings = '', workbook = '') {
  return reader.read({
    filename: 'a.xlsx',
    mimeType: '',
    bytes: office({
      'xl/workbook.xml': workbook,
      'xl/sharedStrings.xml': sharedStrings,
      'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
    }),
  });
}

/**
 * A one-page PDF whose text layer says `line`, with a correct cross-reference
 * table; with `toUnicode`, its font maps codes to text through that CMap.
 */
function pdfSaying(line: string, toUnicode?: string): Buffer {
  const content = `BT /F1 12 Tf 72 720 Td (${line}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    toUnicode
      ? '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 6 0 R >>'
      : '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...(toUnicode ? [`<< /Length ${toUnicode.length} >>\nstream\n${toUnicode}\nendstream`] : []),
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

describe('DocumentAttachmentReaderAdapter', () => {
  it('reads an invoice PDF’s text layer, page by page', async () => {
    const reading = await reader.read({
      filename: 'invoice-42.pdf',
      mimeType: 'application/pdf',
      bytes: pdfSaying('Total due: 1,250.00 EUR'),
    });
    expect(reading).toMatchObject({ kind: 'text', format: 'PDF, 1 page(s)', truncated: false });
    expect(reading.kind === 'text' && reading.text).toContain('Total due: 1,250.00 EUR');
  });

  // What breaks this: a scanned invoice told as a damaged file.
  it('says a PDF with no text in it is a scan', async () => {
    await expect(
      reader.read({ filename: 'scan.pdf', mimeType: 'application/pdf', bytes: pdfSaying('') }),
    ).resolves.toMatchObject({ kind: 'unreadable', why: 'scan' });
  });

  // Invoice PDFs map glyphs to U+0000 in their fonts' ToUnicode,
  // and text that keeps those NULs cannot be stored as the bot's tool result.
  it('reads a PDF whose font maps a glyph to NUL without the NUL', async () => {
    const toUnicode = [
      '/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
      '1 begincodespacerange <00> <FF> endcodespacerange',
      '2 beginbfchar <41> <0041> <7E> <0000> endbfchar',
      'endcmap CMapName currentdict /CMap defineresource pop end end',
    ].join('\n');
    const reading = await reader.read({
      filename: 'factura.pdf',
      mimeType: 'application/pdf',
      bytes: pdfSaying('A~A', toUnicode),
    });
    expect(reading).toMatchObject({ kind: 'text', text: '--- Page 1 ---\nAA' });
  });

  it('reads a Word document’s paragraphs as lines', async () => {
    const reading = await reader.read({
      filename: 'contract.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      bytes: office({
        'word/document.xml':
          '<w:document><w:body><w:p><w:r><w:t>Term: 12 months</w:t></w:r></w:p><w:p><w:r><w:t>Fee &amp; VAT</w:t></w:r></w:p></w:body></w:document>',
      }),
    });
    expect(reading).toMatchObject({ kind: 'text', text: 'Term: 12 months\nFee & VAT' });
  });

  it('reads each sheet of a spreadsheet as CSV, shared strings resolved', async () => {
    const reading = await reader.read({
      filename: 'q3.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: office({
        'xl/workbook.xml':
          '<workbook><sheets><sheet name="Sales" sheetId="1"/></sheets></workbook>',
        'xl/sharedStrings.xml': '<sst><si><t>Region</t></si><si><t>Spain, north</t></si></sst>',
        'xl/worksheets/sheet1.xml':
          '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Total</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>1250.5</v></c></row></sheetData></worksheet>',
      }),
    });
    expect(reading).toMatchObject({
      kind: 'text',
      text: '--- Sheet Sales ---\nRegion,Total\n"Spain, north",1250.5',
    });
  });

  it('keeps an empty cell’s place, before and after the last full one', async () => {
    const reading = await spreadsheet('<row><c/><c><v>1</v></c><c r="C1"/></row>');
    expect(reading).toMatchObject({ kind: 'text', text: '--- Sheet 1 ---\n,1,' });
  });

  it('keeps the spaces a cell’s words are indented with', async () => {
    const reading = await spreadsheet(
      '<row><c t="s"><v>0</v></c><c t="inlineStr"><is><t>  in</t></is></c></row>',
      '<si><t xml:space="preserve">    Rent</t></si>',
    );
    expect(reading).toMatchObject({ text: '--- Sheet 1 ---\n    Rent,  in' });
  });

  it('lists slides by number, each with its own words', async () => {
    const slide = (words: string) => `<p:sld><a:t>${words}</a:t><a:t>here</a:t></p:sld>`;
    const reading = await reader.read({
      filename: 'plan.pptx',
      mimeType: '',
      bytes: office({
        'ppt/slides/slide10.xml': slide('last'),
        'ppt/slides/slide2.xml': slide('first  \t'),
      }),
    });
    expect(reading).toMatchObject({
      kind: 'text',
      text: '--- Slide 2 ---\nfirst  \t here\n\n--- Slide 10 ---\nlast here',
      truncated: false,
    });
  });

  it('drops the spaces at the end of a line of a document and keeps those within it', async () => {
    const reading = await reader.read({
      filename: 'a.docx',
      mimeType: '',
      bytes: office({
        'word/document.xml':
          '<w:p><w:t>a  b </w:t><w:tab/></w:p><w:p><w:t>3 &lt; 4 &#8364;</w:t></w:p>',
      }),
    });
    expect(reading).toMatchObject({ kind: 'text', text: 'a  b\n3 < 4 €' });
  });

  // What breaks this: a cell names a long shared string again and again, and the
  // text is built whole before it is cut to what a bot reads.
  it('stops at what a bot reads when many cells name one long string', async () => {
    const long = 'x'.repeat(1_000_000);
    const started = performance.now();
    const reading = await spreadsheet(
      `<row>${'<c t="s"><v>0</v></c>'.repeat(50_000)}</row>`,
      `<sst><si><t>${long}</t></si></sst>`,
    );
    expect(performance.now() - started).toBeLessThan(QUICK_MS);
    expect(reading).toMatchObject({ kind: 'text', truncated: true });
    expect(reading.kind === 'text' && reading.text.length).toBe(ATTACHMENT_TEXT_MAX);
  });

  it('reads a long string that says nothing once, however many cells name it', async () => {
    const started = performance.now();
    const reading = await spreadsheet(
      `<row>${'<c t="s"><v>0</v></c>'.repeat(5_000)}</row>`,
      `<sst><si>${'<t></t>'.repeat(100_000)}</si></sst>`,
    );
    expect(performance.now() - started).toBeLessThan(QUICK_MS);
    expect(reading).toMatchObject({ kind: 'text' });
  });

  it.each([
    ['tags that never close', '<'.repeat(200_000)],
    ['spaces with no end of line', `a${' '.repeat(200_000)}b`],
  ])('reads a document of %s in a moment', async (_, xml) => {
    const started = performance.now();
    await reader.read({
      filename: 'a.docx',
      mimeType: '',
      bytes: office({ 'word/document.xml': xml }),
    });
    expect(performance.now() - started).toBeLessThan(QUICK_MS);
  });

  it.each([
    ['rows', '<row>'],
    ['cells', '<row><c>'],
    ['row tags', '<row '],
    ['cell tags', '<c '],
  ])('reads a sheet of %s that never close in a moment', async (_, tag) => {
    const started = performance.now();
    const tags = tag.repeat(50_000);
    await spreadsheet(`${tags}</row>`);
    await spreadsheet(`<row>${tags}</c></row>`);
    await spreadsheet(`<row>${tags}</row>`);
    await spreadsheet(tags);
    expect(performance.now() - started).toBeLessThan(QUICK_MS);
  });

  it('shows the start of a long document, and says it was cut', async () => {
    const reading = await reader.read({
      filename: 'a.docx',
      mimeType: '',
      bytes: office({
        'word/document.xml': `${'&#65;b '.repeat(300_000)}`,
      }),
    });
    expect(reading).toMatchObject({
      text: 'Ab '.repeat(ATTACHMENT_TEXT_MAX).slice(0, ATTACHMENT_TEXT_MAX),
      truncated: true,
    });
  });

  // What breaks this: a string of blanks fills nothing, so every cell that names it is read again.
  it('reads a long string of spaces once, however many rows name it', async () => {
    const started = performance.now();
    const reading = await spreadsheet(
      '<row><c t="s"><v>0</v></c></row>'.repeat(50_000),
      `<sst><si>${' '.repeat(1_000_000)}</si></sst>`,
    );
    expect(performance.now() - started).toBeLessThan(QUICK_MS);
    expect(reading).toMatchObject({ kind: 'text', text: '--- Sheet 1 ---', truncated: false });
  });

  // What breaks this: a cut before blanks are folded, which drops the last words of a form.
  it('keeps the words after a million blanks', async () => {
    const reading = await reader.read({
      filename: 'form.docx',
      mimeType: '',
      bytes: office({
        'word/document.xml': `first${'<w:p>  </w:p>'.repeat(400_000)}&#8364; last`,
      }),
    });
    expect(reading).toMatchObject({ text: 'first\n\n€ last', truncated: false });
  });

  it.each([
    ['an entity', '&#65;', 'A'],
    ['a named entity', '&amp;', '&'],
    ['a line break of two characters', 'x\r\ny', 'x\ny'],
    ['spaces at the end of a line', 'x \t \ny', 'x\ny'],
    ['empty lines', 'x\n\n\n\ny', 'x\n\ny'],
  ])('reads %s the same wherever a block of text ends', async (_, xml, text) => {
    for (let before = BLOCK_LENGTH - xml.length; before <= BLOCK_LENGTH; before += 1) {
      const reading = await reader.read({
        filename: 'a.docx',
        mimeType: '',
        bytes: office({ 'word/document.xml': `${' '.repeat(before)}${xml}` }),
      });
      expect(reading).toMatchObject({ text });
    }
  });

  it('quotes a cell with a quote, a comma or a line break in it', async () => {
    const reading = await spreadsheet(
      '<row><c><v>5" pipe, steel</v></c><c><v>6"</v></c><c><v>7</v></c></row>',
    );
    expect(reading).toMatchObject({ text: '--- Sheet 1 ---\n"5"" pipe, steel","6""",7' });
  });

  it('counts a line break written as two characters once', async () => {
    const lines = 'ab\r\n'.repeat(3_000);
    const plain = 'ab\n'.repeat(3_000).trim();
    await expect(
      reader.read({ filename: 'a.txt', mimeType: '', bytes: Buffer.from(lines) }),
    ).resolves.toMatchObject({ text: plain, truncated: false });
    await expect(
      reader.read({
        filename: 'a.pptx',
        mimeType: '',
        bytes: office({ 'ppt/slides/slide1.xml': `<a:t>${lines}</a:t>` }),
      }),
    ).resolves.toMatchObject({ text: `--- Slide 1 ---\n${plain}`, truncated: false });
    const text = `"${'ab\n'.repeat(3_000)}"`;
    await expect(
      spreadsheet('<row><c t="s"><v>0</v></c></row>', `<si>${lines}</si>`),
    ).resolves.toMatchObject({ text: `--- Sheet 1 ---\n${text}`, truncated: false });
  });

  it('reads a workbook whose sheet names never close in a moment', async () => {
    const started = performance.now();
    await spreadsheet('<row/>', '', '<sheet '.repeat(50_000));
    expect(performance.now() - started).toBeLessThan(QUICK_MS);
  });

  // What breaks this: a cap on each piece, and not on all of them.
  it('stops at what a bot reads when each string is short and the cells are many', async () => {
    const started = performance.now();
    const reading = await spreadsheet(
      `<row>${'<c t="s"><v>0</v></c>'.repeat(200_000)}</row>`,
      `<sst><si><t>${'x'.repeat(ATTACHMENT_TEXT_MAX - 100)}</t></si></sst>`,
    );
    expect(performance.now() - started).toBeLessThan(QUICK_MS);
    expect(reading).toMatchObject({ kind: 'text', truncated: true });
    expect(reading.kind === 'text' && reading.text.length).toBe(ATTACHMENT_TEXT_MAX);
  });

  it('calls a text that fits whole, however many empty rows come after it', async () => {
    const header = '--- Sheet 1 ---\n';
    const fits = 'x'.repeat(ATTACHMENT_TEXT_MAX - header.length);
    const row = (value: string) => `<row><c t="inlineStr"><is>${value}</is></c></row>`;
    const empty = '<row><c s="1"/></row>'.repeat(ATTACHMENT_TEXT_MAX);
    await expect(spreadsheet(row(fits) + empty)).resolves.toMatchObject({
      text: header + fits,
      truncated: false,
    });
    await expect(spreadsheet(row(fits) + row('y'))).resolves.toMatchObject({
      text: header + fits,
      truncated: true,
    });
    await expect(spreadsheet(row('a') + empty + row('b'))).resolves.toMatchObject({
      text: `${header}a`,
      truncated: true,
    });
  });

  it('reads the sheets by number, each under its own name, and a string that is not there as empty', async () => {
    const sheet = (cell: string) => `<row><c t="s"><v>${cell}</v></c><c><v>7</v></c></row>`;
    const reading = await reader.read({
      filename: 'a.xlsx',
      mimeType: '',
      bytes: office({
        'xl/worksheets/sheet10.xml': sheet('1'),
        'xl/worksheets/sheet2.xml': '<sheetData/>',
        'xl/worksheets/sheet1.xml': sheet('99') + sheet('0'),
        'xl/workbook.xml':
          '<sheets><sheet name="One"/><sheet name="R&amp;D"/><sheet name="Ten"/></sheets>',
        'xl/sharedStrings.xml': '<si>a</si><si>b</si>',
      }),
    });
    expect(reading).toMatchObject({
      text: '--- Sheet One ---\n,7\na,7\n\n--- Sheet R&D ---\n\n\n--- Sheet Ten ---\nb,7',
      truncated: false,
    });
  });

  describe('when a file inside is too big to open', () => {
    const MIB = 1024 * 1024;
    const TOO_BIG = 41 * MIB;
    const LEFT_OUT = '(left out: too big to open)';
    const readOffice = (
      filename: string,
      files: Record<string, string>,
      sizes: Record<string, number>,
    ) => reader.read({ filename, mimeType: '', bytes: listedAs(office(files), sizes) });

    it('says so in the place of a slide, and reads the next one', async () => {
      await expect(
        readOffice(
          'big.pptx',
          {
            'ppt/slides/slide1.xml': '<a:t>big</a:t>',
            'ppt/slides/slide2.xml': '<a:t>kept</a:t>',
          },
          { 'ppt/slides/slide1.xml': TOO_BIG },
        ),
      ).resolves.toMatchObject({
        text: `--- Slide 1 ---\n${LEFT_OUT}\n\n--- Slide 2 ---\nkept`,
        truncated: true,
      });
    });

    it('says so for a whole document', async () => {
      await expect(
        readOffice(
          'big.docx',
          { 'word/document.xml': '<w:t>big</w:t>' },
          { 'word/document.xml': TOO_BIG },
        ),
      ).resolves.toMatchObject({ text: LEFT_OUT, truncated: true });
    });

    // What breaks this: the cells read as empty, so a bot answers from a table with no words in it.
    it('says so in each cell that names a string of a table left out', async () => {
      const strings = { 'xl/sharedStrings.xml': '<si>big</si>' };
      const sizes = { 'xl/sharedStrings.xml': TOO_BIG };
      await expect(
        readOffice(
          'big.xlsx',
          {
            'xl/worksheets/sheet1.xml': '<row><c t="s"><v>0</v></c><c><v>7</v></c></row>',
            ...strings,
          },
          sizes,
        ),
      ).resolves.toMatchObject({ text: `--- Sheet 1 ---\n${LEFT_OUT},7`, truncated: true });
      await expect(
        readOffice(
          'numbers.xlsx',
          { 'xl/worksheets/sheet1.xml': '<row><c><v>7</v></c></row>', ...strings },
          sizes,
        ),
      ).resolves.toMatchObject({ text: '--- Sheet 1 ---\n7', truncated: false });
    });

    it('reads a workbook whose sheet and strings are both large', async () => {
      await expect(
        readOffice(
          'large.xlsx',
          {
            'xl/worksheets/sheet1.xml': '<row><c t="s"><v>0</v></c></row>',
            'xl/sharedStrings.xml': '<si>word</si>',
          },
          { 'xl/worksheets/sheet1.xml': 18 * MIB, 'xl/sharedStrings.xml': 18 * MIB },
        ),
      ).resolves.toMatchObject({ text: '--- Sheet 1 ---\nword', truncated: false });
    });

    // What breaks this: the limit spent in the archive's order, where the strings come last.
    it('opens the strings before the sheets, and keeps a sheet’s name when another is left out', async () => {
      await expect(
        readOffice(
          'big.xlsx',
          {
            'xl/worksheets/sheet1.xml': '<row><c><v>7</v></c></row>',
            'xl/worksheets/sheet2.xml': '<row><c t="s"><v>0</v></c></row>',
            'xl/sharedStrings.xml': '<si>word</si>',
            'xl/workbook.xml': '<sheet name="Jan"/><sheet name="Feb"/>',
          },
          { 'xl/worksheets/sheet1.xml': 30 * MIB, 'xl/sharedStrings.xml': 15 * MIB },
        ),
      ).resolves.toMatchObject({
        text: `--- Sheet Jan ---\n${LEFT_OUT}\n\n--- Sheet Feb ---\nword`,
        truncated: true,
      });
    });
  });

  it('hands an image back as an image, for the chat to show', async () => {
    await expect(
      reader.read({ filename: 'photo.jpg', mimeType: 'image/jpeg', bytes: Buffer.from([0xff]) }),
    ).resolves.toEqual({ kind: 'image', mimeType: 'image/jpeg' });
  });

  it('leaves archives and programs closed, and says a damaged file could not be read', async () => {
    await expect(
      reader.read({ filename: 'all.zip', mimeType: 'application/zip', bytes: Buffer.from('PK') }),
    ).resolves.toMatchObject({ kind: 'unreadable', why: 'type' });
    await expect(
      reader.read({
        filename: 'setup.exe',
        mimeType: 'application/x-msdownload',
        bytes: Buffer.from('MZ'),
      }),
    ).resolves.toMatchObject({
      kind: 'unreadable',
      why: 'type',
      type: 'application/x-msdownload',
    });
    await expect(
      reader.read({ filename: 'broken.docx', mimeType: '', bytes: Buffer.from('not a zip') }),
    ).resolves.toMatchObject({ kind: 'unreadable', why: 'damaged' });
    const lying = office({ 'word/document.xml': 'x'.repeat(5_000) });
    lying.writeUInt32LE(10, lying.lastIndexOf('word/document.xml') - 46 + 24);
    await expect(
      reader.read({ filename: 'lying.docx', mimeType: '', bytes: lying }),
    ).resolves.toMatchObject({ kind: 'unreadable', why: 'damaged' });
    // With no type sent, the extension says it; with neither, nothing does.
    await expect(
      reader.read({ filename: 'a.xyz', mimeType: '', bytes: Buffer.from('x') }),
    ).resolves.toMatchObject({ why: 'type', type: 'xyz' });
    await expect(
      reader.read({ filename: 'trailing.', mimeType: '', bytes: Buffer.from('x') }),
    ).resolves.toMatchObject({ why: 'untyped' });
  });
});
