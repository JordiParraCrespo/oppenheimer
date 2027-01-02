import { strToU8, type Zippable, zipSync } from 'fflate';
import { OfficeArchive } from '../infrastructure/office-archive.util';

/**
 * Opening the files inside an Office document somebody mailed: no more is
 * unpacked than the limit, whatever the archive says of itself.
 */

const PLENTY = 1_000_000;

function archive(files: Record<string, string>, level: 0 | 6 = 6): Buffer {
  const entries = Object.entries(files).map(([name, text]) => [name, strToU8(text)] as const);
  return Buffer.from(zipSync(Object.fromEntries(entries), { level }));
}

/** Where the directory's entry of the file `name` starts. */
function directoryEntry(zip: Buffer, name: string): number {
  return zip.lastIndexOf(name) - 46;
}

describe('OfficeArchive', () => {
  it('reads each file by name, compressed, stored or empty', () => {
    for (const level of [0, 6] as const) {
      const office = new OfficeArchive(
        archive({ 'a.xml': 'uno y dos: ñ', 'b.xml': '' }, level),
        PLENTY,
      );
      expect(office.names).toEqual(['a.xml', 'b.xml']);
      expect(office.textOf('a.xml')).toBe('uno y dos: ñ');
      expect(office.textOf('b.xml')).toBe('');
      expect(office.textOf('none.xml')).toBe('');
    }
  });

  // Writers put a date or a note beside a file's name, in its header and in the directory.
  it('finds the files past the extra fields and comments of others', () => {
    for (const level of [0, 6] as const) {
      const files: Zippable = {
        a: [strToU8('one'), { level, extra: { 21589: new Uint8Array(5) } }],
        b: [strToU8('two'), { level, comment: 'a note' }],
        c: [strToU8('three'), { level }],
      };
      const office = new OfficeArchive(Buffer.from(zipSync(files)), PLENTY);
      expect(['a', 'b', 'c'].map((name) => office.textOf(name))).toEqual(['one', 'two', 'three']);
    }
  });

  /** `files` with the numbers at `wide` of its last entry, and those of its end record, in 64 bits. */
  function zip64(files: Record<string, string>, wide: readonly number[], end: readonly string[]) {
    const plain = archive(files);
    const entryAt = directoryEntry(plain, Object.keys(files).at(-1) ?? '');
    const endAt = plain.lastIndexOf('PK\x05\x06');
    const date = Buffer.from([9, 0, 3, 0, 7, 7, 7]); // another field first, of three bytes
    const field = Buffer.alloc(4 + wide.length * 8);
    field.writeUInt16LE(1, 0);
    field.writeUInt16LE(wide.length * 8, 2);
    for (const [index, from] of wide.entries()) {
      field.writeBigUInt64LE(BigInt(plain.readUInt32LE(entryAt + from)), 4 + index * 8);
      plain.writeUInt32LE(0xffffffff, entryAt + from);
    }
    plain.writeUInt16LE(date.length + field.length, entryAt + 30);
    const directory = Buffer.concat([plain.subarray(0, endAt), date, field]);
    const wideEnd = Buffer.alloc(56);
    wideEnd.writeBigUInt64LE(BigInt(Object.keys(files).length), 32);
    wideEnd.writeBigUInt64LE(BigInt(plain.readUInt32LE(endAt + 16)), 48);
    const locator = Buffer.alloc(20);
    locator.writeBigUInt64LE(BigInt(directory.length), 8);
    const plainEnd = Buffer.from(plain.subarray(endAt));
    if (end.includes('count')) plainEnd.writeUInt16LE(0xffff, 10);
    if (end.includes('start')) plainEnd.writeUInt32LE(0xffffffff, 16);
    return Buffer.concat([directory, wideEnd, locator, plainEnd]);
  }

  const UNPACKED = 24;
  const PACKED = 20;
  const HEADER_AT = 42;

  // Some writers write every archive this way, however small it is.
  it.each([
    [
      [UNPACKED, PACKED, HEADER_AT],
      ['count', 'start'],
    ],
    [[UNPACKED, PACKED], ['count']],
    [[HEADER_AT], ['start']],
  ])('reads an archive that gives the numbers at %j, and its %j, in 64 bits', (wide, end) => {
    const office = new OfficeArchive(zip64({ a: 'uno', b: 'dos' }, wide, end), PLENTY);
    expect([office.textOf('a'), office.textOf('b')]).toEqual(['uno', 'dos']);
  });

  // What breaks this: a limit for each file, which many files go past together.
  it('counts the files together, and does not open one that no longer fits', () => {
    const office = new OfficeArchive(
      archive({ a: 'x'.repeat(60), b: 'y'.repeat(60), c: 'z'.repeat(40), d: 'w' }),
      100,
    );
    expect(['a', 'b', 'c', 'd'].map((name) => office.textOf(name)?.length ?? null)).toEqual([
      60,
      null,
      40,
      null,
    ]);
  });

  it('counts a file by its packed size when it says it unpacks to nothing', () => {
    const zip = archive({ a: 'x'.repeat(60) }, 0);
    zip.writeUInt32LE(0, directoryEntry(zip, 'a') + 24);
    expect(new OfficeArchive(zip, 50).textOf('a')).toBeNull();
  });

  it('refuses a file that unpacks to more than it says', () => {
    const zip = archive({ a: 'x'.repeat(5_000) });
    zip.writeUInt32LE(10, directoryEntry(zip, 'a') + 24);
    const office = new OfficeArchive(zip, PLENTY);
    expect(() => office.textOf('a')).toThrow(
      expect.objectContaining({ code: 'ERR_BUFFER_TOO_LARGE' }),
    );
  });

  it('refuses what is not an archive, a damaged directory and a compression it does not know', () => {
    expect(() => new OfficeArchive(Buffer.from('not a zip'), PLENTY)).toThrow('Not a ZIP');
    const damaged = archive({ a: 'x' });
    damaged.writeUInt32LE(0, directoryEntry(damaged, 'a'));
    expect(() => new OfficeArchive(damaged, PLENTY)).toThrow('Damaged');
    const unknown = archive({ a: 'x' });
    unknown.writeUInt16LE(12, directoryEntry(unknown, 'a') + 10);
    expect(() => new OfficeArchive(unknown, PLENTY).textOf('a')).toThrow('compression 12');
  });
});
