import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type CliError, ExitCode } from '../lib/errors';
import { createProgram } from '../program';

/**
 * `opp login` signs in and trades the session for a token at once. The API
 * mints none for an account whose email is not verified (`TOKEN_010`), and
 * the CLI says so with the way out instead of a "missing permission" hint.
 */
describe('opp login', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'opp-login-'));
    vi.stubEnv('OPPENHEIMER_CONFIG_DIR', dir);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    rmSync(dir, { recursive: true, force: true });
  });

  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    });

  it('explains that an unverified account must verify its email, and stores nothing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url.endsWith('/api/auth/sign-in/email')) {
          return json(200, {}, { 'set-auth-token': 'session-1' });
        }
        if (url.endsWith('/tokens/permissions')) return json(200, { grantable: ['tokens:read'] });
        if (url.endsWith('/api/auth/get-session')) return json(200, null);
        if (url.endsWith('/tokens')) {
          return json(403, {
            status: 403,
            code: 'TOKEN_010',
            title: 'Verify your email address before issuing a credential',
          });
        }
        return json(404, {});
      }),
    );

    const error = (await createProgram()
      .parseAsync(
        [
          '--api-url',
          'https://api.example.com',
          'login',
          '--email',
          'someone@example.com',
          '--password',
          'pw',
        ],
        { from: 'user' },
      )
      .catch((caught: unknown) => caught)) as CliError;

    expect(error.code).toBe('TOKEN_010');
    expect(error.exitCode).toBe(ExitCode.FORBIDDEN);
    expect(error.message).toMatch(/verified its email/);
    expect(error.hint).toMatch(/verification email/);
    expect(existsSync(join(dir, 'profiles'))).toBe(false);
  });

  const credentialFor = (token: string) =>
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const auth = new Headers(input instanceof Request ? input.headers : init?.headers).get(
        'authorization',
      );
      if (url.endsWith('/me/credential') && auth === `Bearer ${token}`) {
        return json(200, {
          kind: 'api-token',
          userId: `user-${token}`,
          email: `${token}@example.com`,
          grantedScopes: [],
          effectiveScopes: [],
          organizationIds: [],
          expiresAt: null,
        });
      }
      return json(401, { status: 401, title: 'Unauthorized' });
    });

  const run = (...args: string[]) =>
    createProgram().parseAsync(['--api-url', 'https://api.example.com', ...args], {
      from: 'user',
    });

  it('writes default when no profile is named, and a named profile beside it', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.stubGlobal('fetch', credentialFor('personal'));
    await run('login', '--with-token', 'personal');
    vi.stubGlobal('fetch', credentialFor('acme'));
    await run('--profile', 'acme', 'login', '--with-token', 'acme');

    const read = (name: string) =>
      JSON.parse(readFileSync(join(dir, 'profiles', `${name}.json`), 'utf8'));
    expect(read('default')).toMatchObject({ token: 'personal', email: 'personal@example.com' });
    expect(read('acme')).toMatchObject({ token: 'acme', userId: 'user-acme' });
  });

  it('lists the profiles, marking the one this invocation acts as', async () => {
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.stubGlobal('fetch', credentialFor('personal'));
    await run('login', '--with-token', 'personal');
    vi.stubGlobal('fetch', credentialFor('acme'));
    await run('--profile', 'acme', 'login', '--with-token', 'acme');
    out.mockClear();

    vi.stubEnv('OPP_PROFILE', 'acme');
    await run('--json', 'profiles');
    const listed = JSON.parse(String(out.mock.calls.at(-1)?.[0]));
    expect(listed.map((row: { name: string; active: boolean }) => [row.name, row.active])).toEqual([
      ['acme', true],
      ['default', false],
    ]);
    expect(JSON.stringify(listed)).not.toContain('"token"');
  });

  it('still lists the profiles when the one named in the shell is refused, so the hint can be followed', async () => {
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.stubGlobal('fetch', credentialFor('acme'));
    await run('--profile', 'acme', 'login', '--with-token', 'acme');
    out.mockClear();

    vi.stubEnv('OPP_PROFILE', 'ACME');
    await run('--json', 'profiles');
    const listed = JSON.parse(String(out.mock.calls.at(-1)?.[0]));
    expect(listed).toEqual([expect.objectContaining({ name: 'acme', active: false })]);
  });
});
