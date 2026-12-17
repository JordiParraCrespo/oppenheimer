import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configDir,
  DEFAULT_API_URL,
  listProfiles,
  readProfile,
  removeProfile,
  resolveProfile,
  saveProfile,
} from '../lib/config';
import { type CliError, ExitCode } from '../lib/errors';

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'opp-cli-'));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe('configDir', () => {
  it('uses OPPENHEIMER_CONFIG_DIR when no old file is named', () => {
    expect(configDir({ OPPENHEIMER_CONFIG_DIR: '/c' })).toBe('/c');
  });

  it('keeps the default folder for the default old config.json', () => {
    expect(
      configDir({ XDG_CONFIG_HOME: '/xdg', OPPENHEIMER_CONFIG: '/xdg/oppenheimer/config.json' }),
    ).toBe('/xdg/oppenheimer');
  });

  it('gives every other old file a folder of its own, one per path', () => {
    const folders = ['/x/work.json', '/x/work', '/x/work.d/config.json', '/x/config.json'].map(
      (file) => configDir({ XDG_CONFIG_HOME: '/xdg', OPPENHEIMER_CONFIG: file }),
    );
    expect(folders).toEqual([
      '/x/work.json.d',
      '/x/work.d',
      '/x/work.d/config.json.d',
      '/x/config.json.d',
    ]);
    // An old file's profiles never move into a folder another file shares,
    // even when OPPENHEIMER_CONFIG_DIR names one.
    expect(configDir({ OPPENHEIMER_CONFIG_DIR: '/c', OPPENHEIMER_CONFIG: '/x/y.json' })).toBe(
      '/x/y.json.d',
    );
  });

  it('falls back to XDG_CONFIG_HOME, then ~/.config', () => {
    expect(configDir({ XDG_CONFIG_HOME: '/xdg' })).toBe('/xdg/oppenheimer');
    expect(configDir({})).toMatch(/\.config\/oppenheimer$/);
  });
});

describe('a file per profile', () => {
  it('stores each profile in its own file under profiles/', () => {
    saveProfile('work', { apiUrl: 'https://api.example.com', token: 'oppenheimer_pat_w' }, dir);

    expect(JSON.parse(readFileSync(join(dir, 'profiles', 'work.json'), 'utf8')).token).toBe(
      'oppenheimer_pat_w',
    );
    expect(readProfile('work', dir)?.apiUrl).toBe('https://api.example.com');
  });

  it('keeps the token readable only by its owner, in a folder only its owner can enter', () => {
    saveProfile('work', { apiUrl: DEFAULT_API_URL, token: 'secret' }, dir);
    expect(statSync(join(dir, 'profiles', 'work.json')).mode & 0o777).toBe(0o600);
    expect(statSync(join(dir, 'profiles')).mode & 0o777).toBe(0o700);
  });

  it('tightens a profile file that already existed with looser permissions', () => {
    mkdirSync(join(dir, 'profiles'));
    writeFileSync(join(dir, 'profiles', 'work.json'), '{}', { mode: 0o644 });
    saveProfile('work', { apiUrl: DEFAULT_API_URL, token: 'secret' }, dir);
    expect(statSync(join(dir, 'profiles', 'work.json')).mode & 0o777).toBe(0o600);
  });

  it('saving one account leaves the others as they were', () => {
    saveProfile('default', { apiUrl: DEFAULT_API_URL, token: 'personal' }, dir);
    saveProfile('acme', { apiUrl: DEFAULT_API_URL, token: 'acme' }, dir);

    expect(readProfile('default', dir)?.token).toBe('personal');
    expect(listProfiles(dir).map((entry) => entry.name)).toEqual(['acme', 'default']);
  });

  it('removing one account leaves the others signed in', () => {
    saveProfile('default', { apiUrl: DEFAULT_API_URL, token: 'personal' }, dir);
    saveProfile('acme', { apiUrl: DEFAULT_API_URL, token: 'acme' }, dir);
    removeProfile('acme', dir);

    expect(readProfile('acme', dir)).toBeUndefined();
    expect(readProfile('default', dir)?.token).toBe('personal');
  });

  it('refuses a name with capitals rather than folding it onto another profile', () => {
    saveProfile('acme', { apiUrl: DEFAULT_API_URL, token: 'acme' }, dir);

    for (const name of ['Acme', 'ACME']) {
      let caught: CliError | undefined;
      try {
        resolveProfile({ profile: name, env: {}, dir });
      } catch (error) {
        caught = error as CliError;
      }
      expect(caught?.exitCode, name).toBe(ExitCode.USAGE);
      expect(caught?.hint).toMatch(/lowercase/);
    }
    expect(() => saveProfile('Acme', { apiUrl: DEFAULT_API_URL, token: 'x' }, dir)).toThrow();
    expect(readProfile('acme', dir)?.token).toBe('acme');
  });

  it('refuses a profile name that would reach outside the profiles folder', () => {
    for (const name of ['../default', 'a/b', '.hidden', '']) {
      let caught: CliError | undefined;
      try {
        saveProfile(name, { apiUrl: DEFAULT_API_URL, token: 't' }, dir);
      } catch (error) {
        caught = error as CliError;
      }
      expect(caught?.exitCode, name).toBe(ExitCode.USAGE);
    }
    expect(existsSync(join(dir, 'default.json'))).toBe(false);
  });

  it('explains a corrupt profile instead of crashing', () => {
    mkdirSync(join(dir, 'profiles'));
    writeFileSync(join(dir, 'profiles', 'work.json'), 'not json');
    expect(() => readProfile('work', dir)).toThrow(/Could not read/);
  });
});

describe('moving the old single config.json', () => {
  const legacy = {
    currentProfile: 'default',
    profiles: {
      default: { apiUrl: 'https://api.example.com', token: 'personal', email: 'me@example.com' },
      staging: { apiUrl: 'https://staging.example.com', token: 'stage' },
    },
  };

  it('gives each old profile a file of its own, the old default staying default', () => {
    writeFileSync(join(dir, 'config.json'), JSON.stringify(legacy));

    expect(readProfile('default', dir)).toEqual(legacy.profiles.default);
    expect(readProfile('staging', dir)?.token).toBe('stage');
    expect(statSync(join(dir, 'profiles', 'default.json')).mode & 0o777).toBe(0o600);
  });

  it('runs once: the old file is kept aside, and a later login is not overwritten by it', () => {
    writeFileSync(join(dir, 'config.json'), JSON.stringify(legacy));
    listProfiles(dir);
    saveProfile('default', { apiUrl: DEFAULT_API_URL, token: 'newer' }, dir);

    expect(existsSync(join(dir, 'config.json'))).toBe(false);
    expect(existsSync(join(dir, 'config.json.migrated'))).toBe(true);
    expect(readProfile('default', dir)?.token).toBe('newer');
  });

  it('finishes a move cut short, over the profiles it had already written', () => {
    saveProfile('default', legacy.profiles.default, dir);
    writeFileSync(join(dir, 'config.json'), JSON.stringify(legacy));

    expect(readProfile('default', dir)?.token).toBe('personal');
    expect(readProfile('staging', dir)?.token).toBe('stage');
    expect(existsSync(join(dir, 'config.json'))).toBe(false);
  });

  it('never merges a second old file into the accounts of the first', () => {
    const work = join(dir, 'work.json');
    const personal = join(dir, 'personal.json');
    writeFileSync(
      work,
      JSON.stringify({ profiles: { default: { apiUrl: 'http://a', token: 'W' } } }),
    );
    writeFileSync(
      personal,
      JSON.stringify({ profiles: { default: { apiUrl: 'http://b', token: 'P' } } }),
    );
    vi.stubEnv('OPPENHEIMER_CONFIG', work);
    expect(readProfile('default', dir)?.token).toBe('W');

    vi.stubEnv('OPPENHEIMER_CONFIG', personal);
    expect(() => readProfile('default', dir)).toThrow(/another account/);
    expect(existsSync(personal)).toBe(true);

    const own = mkdtempSync(join(tmpdir(), 'opp-cli-own-'));
    expect(readProfile('default', own)?.token).toBe('P');
    rmSync(own, { recursive: true, force: true });
  });

  it("never lets one old file act with another's account, even with no profile name in common", () => {
    const a = join(dir, 'a.json');
    const b2 = join(dir, 'b.json');
    writeFileSync(a, JSON.stringify({ profiles: { default: { apiUrl: 'http://a', token: 'A' } } }));
    writeFileSync(b2, JSON.stringify({ profiles: { work: { apiUrl: 'http://b', token: 'B' } } }));

    vi.stubEnv('OPPENHEIMER_CONFIG', a);
    expect(resolveProfile({ env: process.env }).profile.token).toBe('A');
    vi.stubEnv('OPPENHEIMER_CONFIG', b2);
    expect(resolveProfile({ env: process.env }).profile.token).toBeUndefined();
    expect(resolveProfile({ profile: 'work', env: process.env }).profile.token).toBe('B');
  });

  it("never lets one old file act with another's account when OPPENHEIMER_CONFIG_DIR is set too", () => {
    const a = join(dir, 'a.json');
    const b2 = join(dir, 'b.json');
    writeFileSync(a, JSON.stringify({ profiles: { default: { apiUrl: 'http://a', token: 'A' } } }));
    writeFileSync(b2, JSON.stringify({ profiles: { work: { apiUrl: 'http://b', token: 'B' } } }));
    vi.stubEnv('OPPENHEIMER_CONFIG_DIR', join(dir, 'shared'));

    vi.stubEnv('OPPENHEIMER_CONFIG', a);
    expect(resolveProfile({ env: process.env }).profile.token).toBe('A');
    vi.stubEnv('OPPENHEIMER_CONFIG', b2);
    expect(resolveProfile({ env: process.env }).profile.token).toBeUndefined();
  });

  it("never lets a file without .json act with its .json twin's account", () => {
    const bare = join(dir, 'work');
    writeFileSync(
      bare,
      JSON.stringify({ profiles: { default: { apiUrl: 'http://a', token: 'NOEXT' } } }),
    );
    writeFileSync(
      `${bare}.json`,
      JSON.stringify({ profiles: { ci: { apiUrl: 'http://b', token: 'JSON' } } }),
    );

    vi.stubEnv('OPPENHEIMER_CONFIG', bare);
    expect(resolveProfile({ env: process.env }).profile.token).toBe('NOEXT');
    expect(resolveProfile({ profile: 'ci', env: process.env }).profile.token).toBeUndefined();
    vi.stubEnv('OPPENHEIMER_CONFIG', `${bare}.json`);
    expect(resolveProfile({ env: process.env }).profile.token).toBeUndefined();
    expect(resolveProfile({ profile: 'ci', env: process.env }).profile.token).toBe('JSON');
  });

  it('moves an old name the new layout refuses under a safe one, and says so', () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    writeFileSync(
      join(dir, 'config.json'),
      JSON.stringify({
        currentProfile: 'me@acme',
        profiles: { 'me@acme': { apiUrl: DEFAULT_API_URL, token: 'T' }, 'me-acme': null },
      }),
    );

    expect(listProfiles(dir).map((entry) => [entry.name, entry.profile.token])).toEqual([
      ['me-acme', 'T'],
    ]);
    const said = stderr.mock.calls.map((call) => String(call[0])).join('');
    expect(said).toMatch(/"me@acme" is now "me-acme"/);
    expect(said).toMatch(/opp --profile me-acme /);
  });

  it('keeps two old names that differ only in case as two profiles', () => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    writeFileSync(
      join(dir, 'config.json'),
      JSON.stringify({
        profiles: {
          Acme: { apiUrl: DEFAULT_API_URL, token: 'upper' },
          acme: { apiUrl: DEFAULT_API_URL, token: 'lower' },
        },
      }),
    );

    expect(listProfiles(dir).map((entry) => [entry.name, entry.profile.token])).toEqual([
      ['acme', 'lower'],
      ['acme-2', 'upper'],
    ]);
    expect(() => resolveProfile({ profile: 'Acme', env: {}, dir })).toThrow(/not a valid/);
    expect(resolveProfile({ profile: 'acme-2', env: {}, dir }).profile.token).toBe('upper');
  });

  it('says how to reach an old current profile that was not default', () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    writeFileSync(
      join(dir, 'config.json'),
      JSON.stringify({ ...legacy, currentProfile: 'staging' }),
    );

    listProfiles(dir);
    expect(String(stderr.mock.calls[0]?.[0])).toMatch(/opp --profile staging/);
  });
});

describe('resolveProfile', () => {
  beforeEach(() => {
    saveProfile('default', { apiUrl: 'https://api.example.com', token: 'personal' }, dir);
    saveProfile('acme', { apiUrl: 'https://api.example.com', token: 'acme-token' }, dir);
  });

  const resolve = (options: { profile?: string; env?: NodeJS.ProcessEnv; token?: string }) =>
    resolveProfile({ ...options, env: options.env ?? {}, dir });

  it('acts as default when nothing names a profile', () => {
    const { name, profile } = resolve({});
    expect(name).toBe('default');
    expect(profile.token).toBe('personal');
  });

  it('lets --profile, OPP_PROFILE or OPPENHEIMER_PROFILE pick one, the flag first', () => {
    expect(resolve({ profile: 'acme' }).profile.token).toBe('acme-token');
    expect(resolve({ env: { OPP_PROFILE: 'acme' } }).profile.token).toBe('acme-token');
    expect(resolve({ env: { OPPENHEIMER_PROFILE: 'acme' } }).profile.token).toBe('acme-token');
    expect(resolve({ profile: 'default', env: { OPP_PROFILE: 'acme' } }).name).toBe('default');
  });

  it('never acts with a shell token in place of the account a profile names', () => {
    const { profile } = resolve({
      profile: 'acme',
      env: { OPPENHEIMER_API_TOKEN: 'someone-else', OPPENHEIMER_API_URL: 'https://other' },
    });
    expect(profile.token).toBe('acme-token');
    expect(profile.apiUrl).toBe('https://api.example.com');
  });

  it('never falls back to another account when the named profile has no token', () => {
    const { profile } = resolve({ profile: 'nope', env: { OPPENHEIMER_API_TOKEN: 'x' } });
    expect(profile.token).toBeUndefined();
    expect(profile.apiUrl).toBe(DEFAULT_API_URL);
  });

  it('uses the shell token when no profile is named, as before profiles', () => {
    expect(resolve({ env: { OPPENHEIMER_API_TOKEN: 'env-token' } }).profile.token).toBe(
      'env-token',
    );
  });

  it('puts --token ahead of everything', () => {
    expect(resolve({ profile: 'acme', token: 'flag' }).profile.token).toBe('flag');
  });
});
