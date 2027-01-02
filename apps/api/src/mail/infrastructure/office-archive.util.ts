import { inflateRawSync } from 'node:zlib';

/** The records of a ZIP file this looks for, by the four bytes each starts with. */
const DIRECTORY_END = Buffer.from('PK\x05\x06', 'latin1');
const DIRECTORY_ENTRY = Buffer.from('PK\x01\x02', 'latin1').readUInt32LE();
const DIRECTORY_ENTRY_BYTES = 46;
const FILE_HEADER_BYTES = 30;

/** What a ZIP64 archive writes where a number is given elsewhere, in 64 bits. */
const WIDE = 0xffffffff;
const WIDE_COUNT = 0xffff;
/** The extra field that gives an entry's. */
const ZIP64_FIELD = 1;

const STORED = 0;
const DEFLATED = 8;

interface ArchiveEntry {
  name: string;
  method: number;
  /** Its bytes inside the archive, and what it says it unpacks to. */
  packed: number;
  unpacked: number;
  headerAt: number;
}

/**
 * The files inside an Office document, each unpacked when it is asked for and
 * all of them within one limit. A file costs the larger of its two sizes, and one
 * that unpacks to more than it said throws, so neither memory nor time goes
 * past the limit whatever the archive claims.
 */
export class OfficeArchive {
  private readonly entries: ReadonlyMap<string, ArchiveEntry>;
  private left: number;

  constructor(
    private readonly archive: Buffer,
    maxBytes: number,
  ) {
    this.entries = new Map(Array.from(entriesOf(archive), (entry) => [entry.name, entry]));
    this.left = maxBytes;
  }

  get names(): string[] {
    return [...this.entries.keys()];
  }

  /** The file's text, `''` when there is no such file, and `null` when it does not fit any more. */
  textOf(name: string): string | null {
    const entry = this.entries.get(name);
    if (!entry) return '';
    const cost = Math.max(entry.packed, entry.unpacked);
    if (cost > this.left) return null;
    this.left -= cost;
    return contentOf(this.archive, entry).toString('utf8');
  }
}

/** The entries its directory lists, which stands at the end of the file. */
function* entriesOf(archive: Buffer): Generator<ArchiveEntry> {
  const directory = directoryOf(archive);
  let at = directory.start;
  for (let left = directory.count; left > 0; left -= 1) {
    if (archive.readUInt32LE(at) !== DIRECTORY_ENTRY) throw refusal('Damaged ZIP directory');
    const nameBytes = archive.readUInt16LE(at + 28);
    const extraBytes = archive.readUInt16LE(at + 30);
    const nameAt = at + DIRECTORY_ENTRY_BYTES;
    const extraAt = nameAt + nameBytes;
    // In the order in which a ZIP64 field gives the ones marked as written there.
    const [unpacked, packed, headerAt] = wideNumbers(
      [archive.readUInt32LE(at + 24), archive.readUInt32LE(at + 20), archive.readUInt32LE(at + 42)],
      archive.subarray(extraAt, extraAt + extraBytes),
    );
    yield {
      name: archive.toString('utf8', nameAt, extraAt),
      method: archive.readUInt16LE(at + 10),
      packed,
      unpacked,
      headerAt,
    };
    at = extraAt + extraBytes + archive.readUInt16LE(at + 32);
  }
}

/** Where the directory starts and how many files it lists, from the ZIP64 record when the plain one says they are there. */
function directoryOf(archive: Buffer): { start: number; count: number } {
  const end = archive.lastIndexOf(DIRECTORY_END);
  if (end === -1) throw refusal('Not a ZIP archive');
  const count = archive.readUInt16LE(end + 10);
  const start = archive.readUInt32LE(end + 16);
  if (count !== WIDE_COUNT && start !== WIDE) return { start, count };
  const wideEnd = wideAt(archive, end - 12);
  return { start: wideAt(archive, wideEnd + 48), count: wideAt(archive, wideEnd + 32) };
}

/** `numbers`, each that says it is written wide read from the entry's ZIP64 field, in order. */
function wideNumbers(numbers: readonly number[], extra: Buffer): number[] {
  if (!numbers.includes(WIDE)) return [...numbers];
  let at = 0;
  while (extra.readUInt16LE(at) !== ZIP64_FIELD) at += 4 + extra.readUInt16LE(at + 2);
  at += 4;
  return numbers.map((number) => {
    if (number !== WIDE) return number;
    at += 8;
    return wideAt(extra, at - 8);
  });
}

function wideAt(bytes: Buffer, at: number): number {
  return Number(bytes.readBigUInt64LE(at));
}

function contentOf(archive: Buffer, { method, packed, unpacked, headerAt }: ArchiveEntry): Buffer {
  const nameBytes = archive.readUInt16LE(headerAt + 26);
  const extraBytes = archive.readUInt16LE(headerAt + 28);
  const start = headerAt + FILE_HEADER_BYTES + nameBytes + extraBytes;
  const content = archive.subarray(start, start + packed);
  if (method === STORED) return content;
  if (method !== DEFLATED) throw refusal(`Unknown ZIP compression ${method}`);
  // Zero is not a limit zlib takes, and an empty file is still deflated.
  return inflateRawSync(content, { maxOutputLength: Math.max(1, unpacked) });
}

function refusal(why: string): Error {
  // allow(plain-error): the attachment reader catches it and tells the bot the file is damaged.
  return new Error(why);
}
