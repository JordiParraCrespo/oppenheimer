import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { type GithubFetch, GithubHttp } from '../github-http.adapter';
import { GithubPullsAdapter } from '../github-pulls.adapter';
import { GithubTokensAdapter } from '../github-tokens.adapter';

/**
 * Asking GitHub about a person's own token, against a `fetch` double.
 * What is easy to get quietly wrong: a refusal read as GitHub failing (so the
 * person is told to retry a mistyped token), the expiry header misread (so an
 * expired token keeps being chosen), and the secret leaking into a URL or a
 * rate-limit bucket.
 */
interface Answer {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

function build(answers: Answer[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = vi.fn<GithubFetch>(async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    const answer = answers.shift() ?? { body: [] };
    return new Response(JSON.stringify(answer.body ?? {}), {
      status: answer.status ?? 200,
      headers: answer.headers,
    });
  });
  const http = new GithubHttp(
    new ConfigService({ 'githubApp.apiBaseUrl': 'https://api.github.com' }),
    impl,
  );
  return { adapter: new GithubTokensAdapter(http), pulls: new GithubPullsAdapter(http), calls };
}

const USER = { body: { id: 583231, login: 'ana-dev' } };
const REPOSITORY = {
  id: 99,
  name: 'billing',
  full_name: 'other-org/billing',
  default_branch: 'main',
  private: true,
  archived: false,
  pushed_at: null,
};

describe('asking GitHub about a token', () => {
  it('reads whose it is, when it expires and what it opens', async () => {
    const { adapter } = build([
      { ...USER, headers: { 'github-authentication-token-expiration': '2027-01-24 09:00:00 UTC' } },
      { body: [REPOSITORY] },
    ]);

    const inspection = await adapter.inspect('github_pat_11AAAA');

    expect(inspection).toMatchObject({
      kind: 'fine_grained',
      githubUserId: 583231,
      login: 'ana-dev',
      scopes: null,
      repositories: [{ githubRepoId: 99, fullName: 'other-org/billing', archived: false }],
    });
    expect(inspection.expiresAt?.toISOString()).toBe('2027-01-24T09:00:00.000Z');
  });

  it('reads a classic token’s scopes, and no expiry when GitHub names none', async () => {
    const { adapter } = build([{ ...USER, headers: { 'x-oauth-scopes': 'repo, read:org' } }]);

    const inspection = await adapter.inspect('ghp_AAAAAAAAAAAAAAAAAAAA');

    expect(inspection).toMatchObject({
      kind: 'classic',
      scopes: 'repo, read:org',
      expiresAt: null,
    });
  });

  it('answers a token GitHub refuses with GITHUB_018, not as GitHub failing', async () => {
    const { adapter } = build([{ status: 401, body: { message: 'Bad credentials' } }]);

    await expect(adapter.inspect('ghp_mistyped00000000000')).rejects.toMatchObject({
      code: 'GITHUB_018',
    });
  });

  // What breaks this: one bucket for every token, so one person's limit stops everybody who connects one.
  it('pauses a token GitHub limited, and not another one', async () => {
    const { adapter, calls } = build([
      { status: 429, body: {}, headers: { 'retry-after': '30' } },
      USER,
      { body: [] },
    ]);
    await expect(adapter.inspect('github_pat_one')).rejects.toMatchObject({ code: 'GITHUB_015' });
    await expect(adapter.inspect('github_pat_one')).rejects.toMatchObject({ code: 'GITHUB_015' });
    expect(calls).toHaveLength(1);
    await expect(adapter.inspect('github_pat_two')).resolves.toMatchObject({ login: 'ana-dev' });
  });

  it('sends the token only as a bearer credential, never in a URL', async () => {
    const { adapter, calls } = build([USER, { body: [] }]);

    await adapter.inspect('github_pat_SECRET');

    for (const call of calls) {
      expect(call.url).not.toContain('SECRET');
      expect((call.init.headers as Record<string, string>).authorization).toBe(
        'Bearer github_pat_SECRET',
      );
    }
  });
});

describe('a read GitHub refuses with a 401', () => {
  it('tells the credential before the refusal is thrown', async () => {
    const { pulls } = build([{ status: 401, body: { message: 'Bad credentials' } }]);
    const onUnauthorized = vi.fn().mockResolvedValue(undefined);

    await expect(
      pulls.readPullRequest(
        { token: 'github_pat_revoked', bucket: 'user:1', onUnauthorized },
        'other-org/billing',
        5,
      ),
    ).rejects.toMatchObject({ extensions: { upstreamStatus: 401 } });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('does not tell it about any other refusal', async () => {
    const { pulls } = build([{ status: 403, body: { message: 'Forbidden' } }]);
    const onUnauthorized = vi.fn();

    await expect(
      pulls.readPullRequest({ token: 't', bucket: 'user:1', onUnauthorized }, 'acme/a', 5),
    ).rejects.toBeDefined();
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
