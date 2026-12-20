import {
  BOT_SKILL_PACKAGE_BYTES_MAX,
  BOT_SKILL_PACKAGE_FILE_BYTES_MAX,
  BOT_SKILL_PACKAGE_FILES_MAX,
} from '@oppenheimer/shared';
import { Inflate } from 'fflate';
import type { SkillPackageEntry, SkillPackageRefusal } from '../domain/bot-skill-package.policy';

/** The most a skill's upload may weigh as sent: a zip of the 1 MB a skill holds, or one `SKILL.md`. */
export const SKILL_UPLOAD_BYTES_MAX = 2 * 1024 * 1024;

export type SkillArchiveRead =
  | { ok: true; entries: SkillPackageEntry[]; fallbackName: string }
  | { ok: false; refusal: SkillPackageRefusal | { reason: 'not-an-archive' } };

/**
 * An upload's entries: a lone `SKILL.md` as it is, or a zip's files. The
 * zip's own directory is read first, so the file count and both byte limits
 * are held on the sizes it declares, and each entry's Unix mode says whether
 * it is a symlink. Each entry is then inflated a kilobyte of input at a time
 * and stopped the moment its output passes the size it declared: a directory
 * that understates a bomb's size stops it there, never inflating the rest.
 */
export function readSkillArchive(fileName: string, bytes: Uint8Array): SkillArchiveRead {
  const base = fileName.replace(/^.*[\\/]/, '');
  if (/\.md$/i.test(base)) {
    return { ok: true, entries: [{ path: 'SKILL.md', bytes, symlink: false }], fallbackName: '' };
  }
  const directory = zipDirectory(bytes);
  if (!directory) return { ok: false, refusal: { reason: 'not-an-archive' } };

  const files = directory.filter((entry) => !entry.name.endsWith('/'));
  if (files.length > BOT_SKILL_PACKAGE_FILES_MAX) {
    return {
      ok: false,
      refusal: { reason: 'too-many-files', count: files.length, max: BOT_SKILL_PACKAGE_FILES_MAX },
    };
  }
  let total = 0;
  for (const entry of files) {
    if (entry.size > BOT_SKILL_PACKAGE_FILE_BYTES_MAX) {
      return {
        ok: false,
        refusal: {
          reason: 'file-too-large',
          path: entry.name,
          size: entry.size,
          max: BOT_SKILL_PACKAGE_FILE_BYTES_MAX,
        },
      };
    }
    total += entry.size;
  }
  if (total > BOT_SKILL_PACKAGE_BYTES_MAX) {
    return {
      ok: false,
      refusal: { reason: 'too-large', size: total, max: BOT_SKILL_PACKAGE_BYTES_MAX },
    };
  }

  const entries: SkillPackageEntry[] = [];
  for (const entry of files) {
    const content = inflateEntry(bytes, entry);
    if (content === 'not-an-archive') return { ok: false, refusal: { reason: 'not-an-archive' } };
    if (content === null) {
      return {
        ok: false,
        refusal: {
          reason: 'file-too-large',
          path: entry.name,
          size: entry.size + 1,
          max: BOT_SKILL_PACKAGE_FILE_BYTES_MAX,
        },
      };
    }
    entries.push({ path: entry.name, bytes: content, symlink: entry.symlink });
  }
  return { ok: true, entries, fallbackName: base.replace(/\.zip$/i, '') };
}

interface ZipDirectoryEntry {
  name: string;
  /** Its size once inflated, as the directory declares it. */
  size: number;
  compressedSize: number;
  /** 0 stored, 8 deflated; nothing else is read. */
  method: number;
  /** Where its local header starts. */
  offset: number;
  symlink: boolean;
}

const LOCAL_HEADER = 0x04034b50;
const STORED = 0;
const DEFLATED = 8;
const CHUNK = 1024;

/**
 * One entry's bytes: stored as they are, or inflated a chunk at a time and
 * abandoned as soon as the output passes the size the directory declared.
 * Null for an entry larger than it said, `not-an-archive` for one that cannot
 * be read (another method, a bad header, a stream that ends short).
 */
function inflateEntry(
  bytes: Uint8Array,
  entry: ZipDirectoryEntry,
): Uint8Array | null | 'not-an-archive' {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const at = entry.offset;
  if (at + 30 > bytes.byteLength || view.getUint32(at, true) !== LOCAL_HEADER)
    return 'not-an-archive';
  const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
  const end = start + entry.compressedSize;
  if (end > bytes.byteLength) return 'not-an-archive';
  const data = bytes.subarray(start, end);
  if (entry.method === STORED) return data.byteLength === entry.size ? data.slice() : null;
  if (entry.method !== DEFLATED) return 'not-an-archive';

  const out = new Uint8Array(entry.size);
  let written = 0;
  let over = false;
  const inflate = new Inflate((chunk) => {
    if (over) return;
    if (written + chunk.byteLength > entry.size) {
      over = true;
      return;
    }
    out.set(chunk, written);
    written += chunk.byteLength;
  });
  try {
    for (let from = 0; from < data.byteLength && !over; from += CHUNK) {
      const to = Math.min(from + CHUNK, data.byteLength);
      inflate.push(data.subarray(from, to), to === data.byteLength);
    }
  } catch {
    return 'not-an-archive';
  }
  if (over) return null;
  return written === entry.size ? out : 'not-an-archive';
}

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const UNIX = 3;
const FILE_TYPE = 0o170000;
const SYMLINK = 0o120000;

/** A zip's central directory, read from its end record; null when the bytes are not a zip. */
function zipDirectory(bytes: Uint8Array): ZipDirectoryEntry[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const earliest = Math.max(0, bytes.byteLength - 22 - 0xffff);
  let end = -1;
  for (let at = bytes.byteLength - 22; at >= earliest; at -= 1) {
    if (view.getUint32(at, true) === END_OF_DIRECTORY) {
      end = at;
      break;
    }
  }
  if (end === -1) return null;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const entries: ZipDirectoryEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    if (at + 46 > bytes.byteLength || view.getUint32(at, true) !== DIRECTORY_ENTRY) return null;
    const madeBy = view.getUint16(at + 4, true) >> 8;
    const method = view.getUint16(at + 10, true);
    const compressedSize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const mode = view.getUint32(at + 38, true) >>> 16;
    const offset = view.getUint32(at + 42, true);
    if (size === 0xffffffff || compressedSize === 0xffffffff || offset === 0xffffffff) return null;
    if (at + 46 + nameLength > bytes.byteLength) return null;
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.push({
      name,
      size,
      compressedSize,
      method,
      offset,
      symlink: madeBy === UNIX && (mode & FILE_TYPE) === SYMLINK,
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}
