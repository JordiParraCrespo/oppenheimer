import {
  BOT_SKILL_PACKAGE_BYTES_MAX,
  BOT_SKILL_PACKAGE_FILE_BYTES_MAX,
  BOT_SKILL_PACKAGE_FILES_MAX,
} from '@oppenheimer/shared';
import { unzipSync } from 'fflate';
import type { SkillPackageEntry, SkillPackageRefusal } from '../domain/bot-skill-package.policy';

/** The most a skill's upload may weigh as sent: a zip of the 1 MB a skill holds, or one `SKILL.md`. */
export const SKILL_UPLOAD_BYTES_MAX = 2 * 1024 * 1024;

export type SkillArchiveRead =
  | { ok: true; entries: SkillPackageEntry[]; fallbackName: string }
  | { ok: false; refusal: SkillPackageRefusal | { reason: 'not-an-archive' } };

/**
 * An upload's entries: a lone `SKILL.md` as it is, or a zip's files. The
 * zip's own directory is read first, so the file count and both byte limits
 * are held before anything is inflated (a zip bomb stops there), and each
 * entry's Unix mode says whether it is a symlink. An entry whose inflated
 * size is not the one its directory declared is refused as too large.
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

  let inflated: Record<string, Uint8Array>;
  try {
    inflated = unzipSync(bytes, { filter: (file) => !file.name.endsWith('/') });
  } catch {
    return { ok: false, refusal: { reason: 'not-an-archive' } };
  }
  const entries: SkillPackageEntry[] = [];
  for (const entry of files) {
    const content = inflated[entry.name] ?? new Uint8Array();
    if (content.byteLength !== entry.size) {
      return {
        ok: false,
        refusal: {
          reason: 'file-too-large',
          path: entry.name,
          size: content.byteLength,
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
  symlink: boolean;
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
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const mode = view.getUint32(at + 38, true) >>> 16;
    if (at + 46 + nameLength > bytes.byteLength) return null;
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.push({ name, size, symlink: madeBy === UNIX && (mode & FILE_TYPE) === SYMLINK });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}
