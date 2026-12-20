import { createHash } from 'node:crypto';
import {
  BOT_SKILL_BODY_MAX,
  BOT_SKILL_PACKAGE_BYTES_MAX,
  BOT_SKILL_PACKAGE_FILE_BYTES_MAX,
  BOT_SKILL_PACKAGE_FILES_MAX,
  botSkillNameOf,
} from '@oppenheimer/shared';

/**
 * Reads a skill folder written elsewhere (a GitHub folder, an upload): the
 * Agent Skills layout, `SKILL.md` with YAML front matter, then any other
 * files. Checks the limits before anything is parsed, and refuses rather
 * than trims: a package that does not fit is never installed in part.
 *
 * What the source readers that feed it owe (the install's adapters): a zip
 * reader enforces the file count and both byte limits while it inflates, so
 * a zip bomb stops at the limit instead of filling memory first; every reader
 * says of each entry whether it is a symlink; and the repository passed on
 * to `botSkillTrustOf` is the one the files were fetched from, never a field
 * a hub's listing or the package's own manifest claims.
 */

/** One entry of the folder as the source gave it: a GitHub archive's, or an upload's. */
export interface SkillPackageEntry {
  path: string;
  bytes: Uint8Array;
  /** A symbolic link, which a skill may not carry wherever it points. Every reader sets it. */
  symlink: boolean;
}

export interface SkillPackageFile {
  path: string;
  content: string;
  size: number;
}

export interface SkillPackage {
  name: string;
  description: string;
  body: string;
  userInvocable: boolean;
  modelInvocable: boolean;
  /** `SKILL.md` as it came, front matter included: the scan reads it whole. */
  skillFile: string;
  /** Every file but `SKILL.md`, in path order. */
  files: SkillPackageFile[];
  /** `sha256:<hex>` of every file, `SKILL.md` included, in path order. */
  contentHash: string;
}

/** Why a folder is not installable, with what the console needs to say how far over. */
export type SkillPackageRefusal =
  | { reason: 'empty' }
  | { reason: 'no-skill-file' }
  | { reason: 'too-many-files'; count: number; max: number }
  | { reason: 'file-too-large'; path: string; size: number; max: number }
  | { reason: 'too-large'; size: number; max: number }
  | { reason: 'symlink'; path: string }
  | { reason: 'unsafe-path'; path: string }
  | { reason: 'duplicate-path'; path: string }
  | { reason: 'path-too-long'; path: string; max: number }
  | { reason: 'binary'; path: string }
  | { reason: 'front-matter' }
  | { reason: 'no-name' }
  | { reason: 'no-description' }
  | { reason: 'no-body' }
  | { reason: 'body-too-long'; length: number; max: number };

export type SkillPackageResult =
  | { ok: true; package: SkillPackage }
  | { ok: false; refusal: SkillPackageRefusal };

const SKILL_FILE = 'SKILL.md';
const BINARY_EXTENSIONS = /\.(exe|dll|so|dylib|bin|o|a|class|jar|pyc|wasm)$/i;
const FRONT_MATTER = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;
/** A path's longest, as `bot_skill_file.path` holds it. */
const PATH_MAX = 512;
const utf8 = new TextDecoder('utf-8', { fatal: true });

/** Parses YAML front matter: the API's `yaml`, which the domain does not import. Throws on bad YAML. */
export type FrontMatterParser = (yaml: string) => unknown;

/**
 * Reads the folder. `fallbackName` is the folder's own name, for a
 * `SKILL.md` whose front matter names none (a GitHub folder's last segment,
 * an upload's file name).
 */
export function readSkillPackage(
  entries: readonly SkillPackageEntry[],
  parseYaml: FrontMatterParser,
  fallbackName = '',
): SkillPackageResult {
  const files = entries.filter((entry) => !isDirectory(entry));
  if (files.length === 0) return refuse({ reason: 'empty' });
  for (const entry of files) {
    if (entry.symlink) return refuse({ reason: 'symlink', path: entry.path });
    if (!safePath(entry.path)) return refuse({ reason: 'unsafe-path', path: entry.path });
  }
  const cleaned = files.map((entry) => ({ ...entry, path: clean(entry.path) }));
  const seen = new Set<string>();
  for (const entry of cleaned) {
    if (Array.from(entry.path).length > PATH_MAX) {
      return refuse({ reason: 'path-too-long', path: entry.path, max: PATH_MAX });
    }
    const key = entry.path.normalize('NFC').toLowerCase();
    if (seen.has(key)) return refuse({ reason: 'duplicate-path', path: entry.path });
    seen.add(key);
  }
  const rooted = rootAtSkillFile(cleaned);
  if (!rooted) return refuse({ reason: 'no-skill-file' });
  if (rooted.length > BOT_SKILL_PACKAGE_FILES_MAX) {
    return refuse({
      reason: 'too-many-files',
      count: rooted.length,
      max: BOT_SKILL_PACKAGE_FILES_MAX,
    });
  }
  let total = 0;
  for (const entry of rooted) {
    if (entry.bytes.byteLength > BOT_SKILL_PACKAGE_FILE_BYTES_MAX) {
      return refuse({
        reason: 'file-too-large',
        path: entry.path,
        size: entry.bytes.byteLength,
        max: BOT_SKILL_PACKAGE_FILE_BYTES_MAX,
      });
    }
    total += entry.bytes.byteLength;
  }
  if (total > BOT_SKILL_PACKAGE_BYTES_MAX) {
    return refuse({ reason: 'too-large', size: total, max: BOT_SKILL_PACKAGE_BYTES_MAX });
  }

  const texts: { path: string; content: string; bytes: Uint8Array }[] = [];
  for (const entry of rooted) {
    const content = BINARY_EXTENSIONS.test(entry.path) ? null : textOf(entry.bytes);
    if (content === null) return refuse({ reason: 'binary', path: entry.path });
    texts.push({ path: entry.path, content, bytes: entry.bytes });
  }
  texts.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  const skillFile = texts.find((file) => file.path === SKILL_FILE)?.content ?? '';
  const parsed = parseSkillFile(skillFile, parseYaml);
  if (!parsed.ok) return parsed;
  const { meta, body } = parsed;

  const name = botSkillNameOf(stringField(meta.name) || fallbackName);
  if (!name) return refuse({ reason: 'no-name' });
  const description = stringField(meta.description).replace(/\s+/g, ' ').trim();
  if (!description) return refuse({ reason: 'no-description' });
  if (!body) return refuse({ reason: 'no-body' });
  const length = Array.from(body).length;
  if (length > BOT_SKILL_BODY_MAX) {
    return refuse({ reason: 'body-too-long', length, max: BOT_SKILL_BODY_MAX });
  }

  return {
    ok: true,
    package: {
      name,
      description,
      body,
      userInvocable: !isFalse(meta['user-invocable']),
      modelInvocable: !isTrue(meta['disable-model-invocation']),
      skillFile,
      files: texts
        .filter((file) => file.path !== SKILL_FILE)
        .map((file) => ({ path: file.path, content: file.content, size: file.bytes.byteLength })),
      contentHash: hashOf(texts),
    },
  };
}

/** `sha256:<hex>` of the files in path order, each its path and its bytes. */
export function skillContentHash(files: readonly { path: string; bytes: Uint8Array }[]): string {
  return hashOf([...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)));
}

function hashOf(files: readonly { path: string; bytes: Uint8Array }[]): string {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file.path);
    hash.update('\0');
    hash.update(String(file.bytes.byteLength));
    hash.update('\0');
    hash.update(file.bytes);
  }
  return `sha256:${hash.digest('hex')}`;
}

/** An archive's folder entry: a path ending in a slash, with nothing in it. */
function isDirectory(entry: SkillPackageEntry): boolean {
  return /[/\\]$/.test(entry.path) && entry.bytes.byteLength === 0;
}

/** YAML's `true`, or the word written as a string (`"true"`), as front matter is often quoted. */
function isTrue(value: unknown): boolean {
  return value === true || (typeof value === 'string' && value.trim().toLowerCase() === 'true');
}

function isFalse(value: unknown): boolean {
  return value === false || (typeof value === 'string' && value.trim().toLowerCase() === 'false');
}

function refuse(refusal: SkillPackageRefusal): SkillPackageResult {
  return { ok: false, refusal };
}

/**
 * Relative, forward slashes, no `..`, no drive or root, and no control
 * character (a NUL or a newline in a name): what stays inside the folder and
 * can be stored and written to disk as it is.
 */
function safePath(path: string): boolean {
  if (/\p{Cc}/u.test(path)) return false;
  const normalised = path.replace(/\\/g, '/');
  if (!normalised || normalised.startsWith('/') || /^[a-z]:/i.test(normalised)) return false;
  return !normalised.split('/').some((part) => part === '..');
}

function clean(path: string): string {
  return path
    .replace(/\\/g, '/')
    .split('/')
    .filter((part) => part !== '' && part !== '.')
    .join('/');
}

/**
 * The entries with `SKILL.md` at the root: as they are, or with the one
 * folder every entry sits in taken off (a zip of the folder rather than of
 * its contents). Null when neither has one.
 */
function rootAtSkillFile(entries: SkillPackageEntry[]): SkillPackageEntry[] | null {
  const files = entries.filter((entry) => entry.path !== '');
  if (files.some((entry) => entry.path === SKILL_FILE)) return files;
  const [top] = files[0]?.path.split('/') ?? [];
  if (!top || !files.every((entry) => entry.path.startsWith(`${top}/`))) return null;
  const inner = files.map((entry) => ({ ...entry, path: entry.path.slice(top.length + 1) }));
  return inner.some((entry) => entry.path === SKILL_FILE) ? inner : null;
}

/** The bytes as UTF-8 text without a byte-order mark, or null for a file that is not text. */
function textOf(bytes: Uint8Array): string | null {
  let text: string;
  try {
    text = utf8.decode(bytes);
  } catch {
    return null;
  }
  if (text.includes('\u0000')) return null;
  return text.startsWith('\uFEFF') ? text.slice(1) : text;
}

function parseSkillFile(
  text: string,
  parseYaml: FrontMatterParser,
):
  | { ok: true; meta: Record<string, unknown>; body: string }
  | { ok: false; refusal: SkillPackageRefusal } {
  const match = FRONT_MATTER.exec(text);
  if (!match) return { ok: true, meta: {}, body: text.trim() };
  let meta: unknown;
  try {
    meta = parseYaml(match[1] ?? '');
  } catch {
    return { ok: false, refusal: { reason: 'front-matter' } };
  }
  if (meta !== null && meta !== undefined && (typeof meta !== 'object' || Array.isArray(meta))) {
    return { ok: false, refusal: { reason: 'front-matter' } };
  }
  return {
    ok: true,
    meta: (meta ?? {}) as Record<string, unknown>,
    body: text.slice(match[0].length).trim(),
  };
}

function stringField(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}
