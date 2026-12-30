import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { CliError, ExitCode } from './errors';

export interface Profile {
  apiUrl: string;
  /** The API token secret. Stored in a 0600 file, never logged. */
  token?: string;
  /** Id of that token, so `opp logout` can revoke it server-side. */
  tokenId?: string;
  email?: string;
  userId?: string;
}

export const DEFAULT_API_URL = 'http://localhost:3001';
export const DEFAULT_PROFILE = 'default';

/**
 * A profile's name is a file name, so it can never climb out of the profiles
 * folder, and it is lowercase: on a case-insensitive disk (macOS's default)
 * `Acme.json` and `acme.json` are one file. A name with capitals is refused,
 * never folded: older versions kept `ACME` and `acme` apart, so folding would
 * turn a script's `--profile ACME` into another account's token.
 */
const PROFILE_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/**
 * The CLI's config directory. An old single file named by `$OPPENHEIMER_CONFIG`
 * (what older versions read) decides it first, so its profiles always land in
 * that file's own folder, whatever `$OPPENHEIMER_CONFIG_DIR` says; then
 * `$OPPENHEIMER_CONFIG_DIR`, then `$XDG_CONFIG_HOME/oppenheimer`, then
 * `~/.config/oppenheimer`.
 */
export function configDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.OPPENHEIMER_CONFIG) return legacyFileDir(env.OPPENHEIMER_CONFIG, env);
  if (env.OPPENHEIMER_CONFIG_DIR) return env.OPPENHEIMER_CONFIG_DIR;
  return defaultDir(env);
}

function defaultDir(env: NodeJS.ProcessEnv): string {
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'oppenheimer');
}

/**
 * Older versions kept one account set per file, and people pointed
 * `OPPENHEIMER_CONFIG` at several (`work.json`, `personal.json`). Each file
 * gets the folder `<file>.d` beside it, one folder per path, so two files never
 * share profiles and one file's commands can never pick up the other's token.
 * Only the default `config.json` keeps the default folder.
 */
function legacyFileDir(file: string, env: NodeJS.ProcessEnv): string {
  const usual = defaultDir(env);
  return resolve(file) === join(usual, 'config.json') ? usual : `${file}.d`;
}

export function profilesDir(dir = configDir()): string {
  return join(dir, 'profiles');
}

export function assertProfileName(name: string): string {
  if (!PROFILE_NAME.test(name)) {
    throw new CliError(
      `"${name}" is not a valid profile name.`,
      ExitCode.USAGE,
      /[A-Z]/.test(name)
        ? 'Profile names are lowercase. `opp profiles` lists the ones on this machine.'
        : 'Use lowercase letters, digits, "-" and "_" (64 at most), starting with a letter or digit.',
    );
  }
  return name;
}

function profilePath(name: string, dir: string): string {
  return join(profilesDir(dir), `${assertProfileName(name)}.json`);
}

export function readProfile(name: string, dir = configDir()): Profile | undefined {
  migrateLegacyConfig(dir);
  const path = profilePath(name, dir);
  if (!existsSync(path)) return undefined;
  return parseProfile(path);
}

export function listProfiles(dir = configDir()): Array<{ name: string; profile: Profile }> {
  migrateLegacyConfig(dir);
  const folder = profilesDir(dir);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((file) => file.endsWith('.json') && PROFILE_NAME.test(file.slice(0, -5)))
    .map((file) => file.slice(0, -5))
    .sort()
    .map((name) => ({ name, profile: parseProfile(join(folder, `${name}.json`)) }));
}

export function saveProfile(name: string, profile: Profile, dir = configDir()): void {
  migrateLegacyConfig(dir);
  writePrivate(profilePath(name, dir), profile);
}

export function removeProfile(name: string, dir = configDir()): void {
  migrateLegacyConfig(dir);
  rmSync(profilePath(name, dir), { force: true });
}

/**
 * Resolve the profile a command acts as. The name comes from `--profile`, then
 * `OPP_PROFILE` (or `OPPENHEIMER_PROFILE`), then `default`. A profile named
 * explicitly is one account: its stored token and URL are used, never
 * `OPPENHEIMER_API_TOKEN`'s, so a token in the shell cannot quietly act in
 * place of the account that was asked for. `--token` and `--api-url` still win.
 */
export function resolveProfile(options: {
  profile?: string;
  apiUrl?: string;
  token?: string;
  env?: NodeJS.ProcessEnv;
  dir?: string;
}): { name: string; profile: Profile } {
  const env = options.env ?? process.env;
  const named = options.profile ?? env.OPP_PROFILE ?? env.OPPENHEIMER_PROFILE;
  const name = assertProfileName(named ?? DEFAULT_PROFILE);
  const stored = readProfile(name, options.dir ?? configDir(env));
  const fromEnv = named === undefined;

  return {
    name,
    profile: {
      apiUrl:
        options.apiUrl ??
        (fromEnv ? env.OPPENHEIMER_API_URL : undefined) ??
        stored?.apiUrl ??
        env.OPPENHEIMER_API_URL ??
        DEFAULT_API_URL,
      token: options.token ?? (fromEnv ? env.OPPENHEIMER_API_TOKEN : undefined) ?? stored?.token,
      tokenId: stored?.tokenId,
      email: stored?.email,
      userId: stored?.userId,
    },
  };
}

/**
 * Move the single `config.json` older versions wrote into a file per profile.
 * It never merges two accounts: a profile already written with another token
 * or URL (a second old file that shared this folder) stops the move before
 * anything is written, the old file left in place. An old name the new layout
 * refuses (`me@acme`) moves under a safe one (`me-acme`), said on stderr. The
 * old file is renamed, not deleted, so the move runs once and loses nothing.
 */
function migrateLegacyConfig(dir: string): void {
  const legacy = process.env.OPPENHEIMER_CONFIG ?? join(dir, 'config.json');
  if (!existsSync(legacy)) return;

  let parsed: { currentProfile?: string; profiles?: Record<string, Profile | null> };
  try {
    parsed = JSON.parse(readFileSync(legacy, 'utf8'));
  } catch (error) {
    throw new CliError(
      `Could not read ${legacy}: ${error instanceof Error ? error.message : String(error)}`,
      ExitCode.FAILURE,
      'Fix or delete the file, then run `opp login` again.',
    );
  }

  const moves = planMoves(parsed.profiles ?? {});
  const writes: Array<{ path: string; profile: Profile }> = [];
  for (const { from, to, profile } of moves) {
    const path = profilePath(to, dir);
    if (!existsSync(path)) {
      writes.push({ path, profile });
      continue;
    }
    const existing = parseProfile(path);
    if (existing.token !== profile.token || existing.apiUrl !== profile.apiUrl) {
      throw new CliError(
        `${legacy} holds a profile "${from}" for another account than ${path}, so it was not moved.`,
        ExitCode.FAILURE,
        'Move the file elsewhere and name it with OPPENHEIMER_CONFIG=<its new path>: it gets a folder of its own beside it.',
      );
    }
  }
  for (const { path, profile } of writes) writePrivate(path, profile);
  renameSync(legacy, `${legacy}.migrated`);

  const renamed = moves.filter((move) => move.from !== move.to);
  const current = moves.find((move) => move.from === parsed.currentProfile);
  const notes = [
    ...renamed.map((move) => `Profile "${move.from}" is now "${move.to}".`),
    ...(current && current.to !== DEFAULT_PROFILE
      ? [
          `A command without --profile uses "default"; "${current.to}" was your current profile: ` +
            `use \`opp --profile ${current.to} …\` or OPP_PROFILE=${current.to}.`,
        ]
      : []),
  ];
  if (notes.length > 0) {
    process.stderr.write(
      `Profiles now have a file each under ${profilesDir(dir)}.\n${notes.join('\n')}\n`,
    );
  }
}

/**
 * Each old profile's new name: lowercase, valid as a file name, and distinct,
 * so two old names that differ only in case never land in one file. A name
 * already valid as it is keeps it.
 */
function planMoves(
  profiles: Record<string, Profile | null>,
): Array<{ from: string; to: string; profile: Profile }> {
  const entries = Object.entries(profiles).filter(
    (entry): entry is [string, Profile] => !!entry[1] && typeof entry[1] === 'object',
  );
  const kept = entries.filter(([from]) => PROFILE_NAME.test(from));
  const taken = new Set(kept.map(([from]) => from));
  const moves = kept.map(([from, profile]) => ({ from, to: from, profile }));
  for (const [from, profile] of entries) {
    if (PROFILE_NAME.test(from)) continue;
    const base =
      from
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^[-_]+/, '')
        .slice(0, 60) || 'profile';
    let to = base;
    for (let n = 2; taken.has(to); n++) to = `${base}-${n}`;
    taken.add(to);
    moves.push({ from, to, profile });
  }
  return moves;
}

function parseProfile(path: string): Profile {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Profile;
  } catch (error) {
    throw new CliError(
      `Could not read ${path}: ${error instanceof Error ? error.message : String(error)}`,
      ExitCode.FAILURE,
      'Fix or delete the file, then run `opp login` again.',
    );
  }
}

/** Write a file only its owner can read, in a folder only its owner can enter. */
function writePrivate(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  // `writeFileSync`'s mode only applies when creating the file, so an existing
  // one keeps whatever permissions it had: tighten it either way.
  chmodSync(path, 0o600);
}
