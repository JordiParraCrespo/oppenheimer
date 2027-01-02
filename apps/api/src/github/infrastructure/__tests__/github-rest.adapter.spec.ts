import { generateKeyPairSync } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { CapabilitiesService, FakeClock, Time } from '@oppenheimer/backend-core';
import { describe, expect, it, vi } from 'vitest';
import { GithubErrors } from '../../domain/github.errors';
import { type GithubFetch, GithubHttp } from '../github-http.adapter';
import { GithubIssuesAdapter } from '../github-issues.adapter';
import { GithubPullsAdapter } from '../github-pulls.adapter';
import { GithubRestAdapter } from '../github-rest.adapter';

const NOW = new Date('2026-09-19T11:00:00Z');

/**
 * The adapter is the only thing in this module that talks to GitHub, and it
 * owns two things a client library would otherwise: the App JWT and pagination.
 * Both are asserted here against a `fetch` double, so these tests never touch
 * the network.
 *
 * The rest is the part that is easy to get quietly wrong — a token in a URL, a
 * rejected OAuth code answered with 200, a suspended installation and a bad App
 * key collapsing into one error code.
 */

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const CONFIG: Record<string, string> = {
  'githubApp.appId': '1234567',
  'githubApp.privateKey': privateKey,
  'githubApp.webhookSecret': 'whsec',
  'githubApp.clientId': 'Iv1.abc',
  'githubApp.clientSecret': 'shhh',
  'githubApp.slug': 'oppenheimer-sessions',
  'githubApp.apiBaseUrl': 'https://api.github.com',
  'githubApp.oauthBaseUrl': 'https://github.com',
};

function configWith(values: Record<string, string> = CONFIG): ConfigService {
  return new ConfigService(values);
}

interface Answer {
  status?: number;
  body?: unknown;
  link?: string;
  headers?: Record<string, string>;
}

/** Records every call and answers them in order. */
function fakeFetch(answers: Answer[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = vi.fn<GithubFetch>(async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    const answer = answers.shift() ?? { body: {} };
    return new Response(JSON.stringify(answer.body ?? {}), {
      status: answer.status ?? 200,
      headers: { ...answer.headers, ...(answer.link ? { link: answer.link } : {}) },
    });
  });
  return { impl, calls, raw: impl };
}

function build(answers: Answer[], options: { configured?: boolean } = {}) {
  const http = fakeFetch(answers);
  const capabilities = new CapabilitiesService({ github_app: options.configured ?? true });
  return {
    adapter: new GithubRestAdapter(
      configWith(),
      capabilities,
      new GithubHttp(configWith(), http.impl),
      new FakeClock(Time.fromDate(NOW)),
    ),
    http,
  };
}

const TOKEN_ANSWER: Answer = {
  body: { token: 'ghs_minted', expires_at: '2026-09-19T12:00:00.000Z' },
};

const INSTALLATION = {
  id: 45678901,
  account: { login: 'acme-labs', id: 91004417, type: 'Organization' },
  repository_selection: 'selected',
  suspended_at: null,
};

const REPOSITORY = {
  id: 831004242,
  name: 'oppenheimer',
  full_name: 'acme-labs/oppenheimer',
  default_branch: 'main',
  private: true,
  archived: false,
  pushed_at: '2026-09-18T10:00:00.000Z',
};

function headerOf(init: RequestInit, name: string): string | undefined {
  return (init.headers as Record<string, string> | undefined)?.[name];
}

describe('configuration', () => {
  it('asks the capability rather than re-deriving one of its own', () => {
    expect(build([]).adapter.isConfigured()).toBe(true);
    expect(build([], { configured: false }).adapter.isConfigured()).toBe(false);
  });

  it('answers GITHUB_002 rather than calling GitHub unconfigured', async () => {
    const { adapter, http } = build([], { configured: false });

    await expect(adapter.mintRepositoryToken(45678901, 831004242)).rejects.toMatchObject({
      code: 'GITHUB_002',
    });
    expect(http.raw).not.toHaveBeenCalled();
  });
});

describe('the App JWT', () => {
  it('is an RS256 JWT issued by the App, short-lived and backdated', async () => {
    const { adapter, http } = build([TOKEN_ANSWER]);

    await adapter.mintRepositoryToken(45678901, 831004242);

    const authorization = headerOf(http.calls[0].init, 'authorization') ?? '';
    const [rawHeader, rawPayload, signature] = authorization.replace('Bearer ', '').split('.');
    expect(signature).toBeTruthy();

    const header = JSON.parse(Buffer.from(rawHeader, 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(rawPayload, 'base64url').toString('utf8'));
    const now = NOW.getTime() / 1000;

    expect(header).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(payload.iss).toBe('1234567');
    // Backdated a minute, and under the ten minutes GitHub allows from issue to expiry.
    expect(payload.iat).toBe(now - 60);
    expect(payload.exp).toBe(now + 540);
  });

  it('restores escaped newlines in a single-line private key', async () => {
    const http = fakeFetch([TOKEN_ANSWER]);
    const escaped = { ...CONFIG, 'githubApp.privateKey': privateKey.replace(/\n/g, '\\n') };
    const adapter = new GithubRestAdapter(
      configWith(escaped),
      new CapabilitiesService({ github_app: true }),
      new GithubHttp(configWith(escaped), http.impl),
      new FakeClock(Time.fromDate(NOW)),
    );

    await expect(adapter.mintRepositoryToken(45678901, 831004242)).resolves.toMatchObject({
      token: 'ghs_minted',
    });
  });
});

describe('minting a repository token', () => {
  it('asks for one repository, with contents and metadata only', async () => {
    const { adapter, http } = build([TOKEN_ANSWER]);

    const minted = await adapter.mintRepositoryToken(45678901, 831004242);

    expect(http.calls[0].url).toBe(
      'https://api.github.com/app/installations/45678901/access_tokens',
    );
    expect(http.calls[0].init.method).toBe('POST');
    expect(JSON.parse(String(http.calls[0].init.body))).toEqual({
      repository_ids: [831004242],
      permissions: { contents: 'write', metadata: 'read' },
    });
    expect(minted).toEqual({
      token: 'ghs_minted',
      expiresAt: new Date('2026-09-19T12:00:00.000Z'),
    });
  });

  it('sends the version and agent headers GitHub requires, and no credential in the URL', async () => {
    const { adapter, http } = build([TOKEN_ANSWER]);

    await adapter.mintRepositoryToken(45678901, 831004242);

    const { url, init } = http.calls[0];
    expect(headerOf(init, 'accept')).toBe('application/vnd.github+json');
    expect(headerOf(init, 'x-github-api-version')).toBe('2022-11-28');
    expect(headerOf(init, 'user-agent')).toBeTruthy();
    expect(url).not.toContain('Bearer');
    expect(init.signal).toBeDefined();
  });

  it('keeps a suspended install, a missing one and a repository apart', async () => {
    // One code for all three is how the catalog stops being worth having.
    await expect(
      build([{ status: 422, body: { message: 'not accessible' } }]).adapter.mintRepositoryToken(
        45678901,
        831004242,
      ),
    ).rejects.toMatchObject({ code: 'GITHUB_010' });
    await expect(
      build([{ status: 404 }]).adapter.mintRepositoryToken(45678901, 831004242),
    ).rejects.toMatchObject({ code: 'GITHUB_001' });
    await expect(
      build([{ status: 403 }]).adapter.listInstallationRepositories(45678901),
    ).rejects.toMatchObject({ code: 'GITHUB_008' });
  });

  it('reports a rejected App credential as a configuration problem', async () => {
    await expect(
      build([{ status: 401 }]).adapter.mintRepositoryToken(45678901, 831004242),
    ).rejects.toMatchObject({ code: 'GITHUB_002' });
  });

  it('reports upstream trouble as a 502, keeping GitHub’s own sentence out of the detail', async () => {
    const { adapter } = build([{ status: 503, body: { message: 'Service unavailable' } }]);

    await expect(adapter.mintRepositoryToken(45678901, 831004242)).rejects.toMatchObject({
      code: 'GITHUB_009',
      detail: 'GitHub answered this request with an error.',
      upstreamMessage: 'Service unavailable',
    });
  });

  it('reports a request GitHub never answered as upstream trouble', async () => {
    const failing: GithubFetch = async () => {
      throw new Error('The operation was aborted due to timeout');
    };
    const adapter = new GithubRestAdapter(
      configWith(),
      new CapabilitiesService({ github_app: true }),
      new GithubHttp(configWith(), failing),
      new FakeClock(Time.fromDate(NOW)),
    );

    await expect(adapter.mintRepositoryToken(45678901, 831004242)).rejects.toMatchObject({
      code: 'GITHUB_009',
    });
  });

  // What breaks this: a proxy's HTML page under a 200 answering as this API's own 500.
  it('reports a success that is not JSON as upstream trouble, with the status it came under', async () => {
    const html: GithubFetch = async () => new Response('<html>proxy</html>');
    const http = new GithubHttp(configWith(), html);

    await expect(
      http.request('https://api.github.com/user', {
        bucket: 'app',
        unauthorized: GithubErrors.APP_NOT_CONFIGURED,
      }),
    ).rejects.toMatchObject({ code: 'GITHUB_009', extensions: { upstreamStatus: 200 } });
  });
});

describe('listing an installation’s repositories', () => {
  it('follows every page GitHub offers', async () => {
    const { adapter, http } = build([
      TOKEN_ANSWER,
      {
        body: { total_count: 2, repositories: [REPOSITORY] },
        link: '<https://api.github.com/installation/repositories?per_page=100&page=2>; rel="next", <https://api.github.com/installation/repositories?per_page=100&page=2>; rel="last"',
      },
      { body: { total_count: 2, repositories: [{ ...REPOSITORY, id: 2, name: 'two' }] } },
    ]);

    const { items: repositories, stoppedShort } =
      await adapter.listInstallationRepositories(45678901);

    expect(repositories.map((r) => r.githubRepoId)).toEqual([831004242, 2]);
    expect(stoppedShort).toBe(false);
    expect(http.calls[1].url).toBe('https://api.github.com/installation/repositories?per_page=100');
    expect(http.calls[2].url).toContain('page=2');
    expect(repositories[0]).toMatchObject({
      fullName: 'acme-labs/oppenheimer',
      defaultBranch: 'main',
      pushedAt: '2026-09-18T10:00:00.000Z',
    });
  });

  it('stops when GitHub offers no next link', async () => {
    const { adapter, http } = build([
      TOKEN_ANSWER,
      {
        body: { total_count: 1, repositories: [REPOSITORY] },
        link: '<https://api.github.com/installation/repositories?per_page=100&page=2>; rel="last"',
      },
    ]);

    await adapter.listInstallationRepositories(45678901);

    expect(http.calls).toHaveLength(2);
  });
});

describe('listing a repository’s branches', () => {
  it('resolves the one repository by id, then reads its branches', async () => {
    const { adapter, http } = build([
      TOKEN_ANSWER,
      { body: REPOSITORY },
      {
        body: [
          { name: 'main', commit: { sha: 'aaa' }, protected: true },
          { name: 'feature', commit: { sha: 'bbb' } },
        ],
      },
    ]);

    const listing = await adapter.listRepositoryBranches(45678901, 831004242);

    // Three calls: a token, the repository, its branches. The installation's
    // whole repository set is never paginated to answer a question about one.
    expect(http.calls).toHaveLength(3);
    expect(http.calls[1].url).toBe('https://api.github.com/repositories/831004242');
    expect(http.calls[2].url).toBe(
      'https://api.github.com/repos/acme-labs/oppenheimer/branches?per_page=100',
    );
    expect(listing.defaultBranch).toBe('main');
    expect(listing.items).toEqual([
      { name: 'main', commitSha: 'aaa', protected: true },
      { name: 'feature', commitSha: 'bbb', protected: false },
    ]);
  });

  it('reads GitHub’s 404 on that repository as “not in this installation”', async () => {
    const { adapter, http } = build([TOKEN_ANSWER, { status: 404 }]);

    await expect(adapter.listRepositoryBranches(45678901, 999)).rejects.toMatchObject({
      code: 'GITHUB_010',
    });
    // GitHub answers coverage; nothing rebuilds the allowlist in process to ask.
    expect(http.calls).toHaveLength(2);
  });
});

describe('the installation claim proof', () => {
  it('exchanges the code and reports what GitHub lists for that account', async () => {
    const { adapter, http } = build([
      { body: { access_token: 'ghu_user', refresh_token: 'ghr_user', expires_in: 28800 } },
      { body: { total_count: 1, installations: [INSTALLATION] } },
      { body: { id: 583231, login: 'ana' } },
    ]);

    const authorization = await adapter.listUserInstallations('the-oauth-code');

    expect(http.calls[0].url).toBe('https://github.com/login/oauth/access_token');
    expect(JSON.parse(String(http.calls[0].init.body))).toEqual({
      client_id: 'Iv1.abc',
      client_secret: 'shhh',
      code: 'the-oauth-code',
    });
    // The user token authenticates the listing, and never leaves this adapter.
    expect(headerOf(http.calls[1].init, 'authorization')).toBe('Bearer ghu_user');
    // Visibility only. What the installation *is* comes from the App's own read.
    expect(authorization.installations.items).toEqual([{ githubInstallationId: 45678901 }]);
    // Who authorized, and the tokens kept (sealed) to act in their name.
    expect(authorization.user).toEqual({ githubUserId: 583231, login: 'ana' });
    // Eight hours from when GitHub answered; no lapse named for the refresh token is none known.
    expect(authorization.tokens).toEqual({
      accessToken: 'ghu_user',
      accessExpiresAt: new Date('2026-09-19T19:00:00Z'),
      refreshToken: 'ghr_user',
      refreshExpiresAt: null,
    });
  });

  it('reads each lapse of a refreshed grant from its own field, in seconds', async () => {
    const { adapter } = build([
      {
        body: {
          access_token: 'ghu_new',
          expires_in: 3600,
          refresh_token: 'ghr_new',
          refresh_token_expires_in: 86_400,
        },
      },
    ]);

    await expect(adapter.refreshUserToken('ghr_old')).resolves.toEqual({
      accessToken: 'ghu_new',
      accessExpiresAt: new Date('2026-09-19T12:00:00Z'),
      refreshToken: 'ghr_new',
      refreshExpiresAt: new Date('2026-09-20T11:00:00Z'),
    });
  });

  // What breaks it: the App's own wrong secret read as the person's token refused, which
  // deletes the connection of everybody whose token falls due.
  it.each([
    ['says the token is spent', { body: { error: 'bad_refresh_token' } }, 'GITHUB_005'],
    ["refuses the App's secret", { body: { error: 'incorrect_client_credentials' } }, 'GITHUB_002'],
    ['answers 401', { status: 401, body: {} }, 'GITHUB_002'],
    ['answers nothing', { body: {} }, 'GITHUB_009'],
    ['answers 404', { status: 404, body: {} }, 'GITHUB_009'],
    ['limits the App', { status: 429, body: {} }, 'GITHUB_015'],
  ])('calls a refresh token spent only when GitHub does: it %s', async (_, answer, code) => {
    const { adapter } = build([answer]);

    await expect(adapter.refreshUserToken('ghr_old')).rejects.toMatchObject({ code });
  });

  it('refuses a code GitHub rejects with a 200 and an error field', async () => {
    const { adapter, http } = build([{ body: { error: 'bad_verification_code' } }]);

    await expect(adapter.listUserInstallations('stale')).rejects.toMatchObject({
      code: 'GITHUB_005',
    });
    expect(http.calls).toHaveLength(1);
  });

  it('reads the installation with the App JWT, suspension included', async () => {
    const { adapter, http } = build([
      { body: { ...INSTALLATION, suspended_at: '2026-09-19T09:00:00.000Z' } },
    ]);

    const claim = await adapter.readInstallation(45678901);

    expect(http.calls[0].url).toBe('https://api.github.com/app/installations/45678901');
    expect(claim).toEqual({
      githubInstallationId: 45678901,
      accountLogin: 'acme-labs',
      accountId: 91004417,
      accountType: 'Organization',
      repositorySelection: 'selected',
      suspendedAt: new Date('2026-09-19T09:00:00.000Z'),
    });
  });

  it('refuses an installation whose account carries no id, rather than proving a claim against nothing', async () => {
    await expect(
      build([
        { body: { ...INSTALLATION, account: { login: 'acme-labs', type: 'User' } } },
      ]).adapter.readInstallation(45678901),
    ).rejects.toMatchObject({ code: 'GITHUB_009' });
  });

  it('refuses an installation GitHub describes without an account', async () => {
    await expect(
      build([{ body: { ...INSTALLATION, account: null } }]).adapter.readInstallation(45678901),
    ).rejects.toMatchObject({ code: 'GITHUB_009' });
    await expect(
      build([
        { body: { ...INSTALLATION, account: { login: 'acme-labs', type: 'Enterprise' } } },
      ]).adapter.readInstallation(45678901),
    ).rejects.toMatchObject({ code: 'GITHUB_009' });
  });
});

describe('reading the authorizing person’s organization membership', () => {
  const AUTHORIZATION = {
    installations: { items: [{ githubInstallationId: 45678901 }], stoppedShort: false },
    user: { githubUserId: 583231, login: 'ana' },
    tokens: {
      accessToken: 'ghu_ana',
      accessExpiresAt: null,
      refreshToken: null,
      refreshExpiresAt: null,
    },
  };

  it('asks about that organization with her own token', async () => {
    const { adapter, http } = build([
      { body: { state: 'active', role: 'admin', organization: { login: 'acme-labs' } } },
    ]);

    await expect(adapter.readOrganizationMembership(AUTHORIZATION, 'acme-labs')).resolves.toEqual({
      active: true,
      admin: true,
    });
    expect(http.calls[0].url).toBe('https://api.github.com/user/memberships/orgs/acme-labs');
    expect(headerOf(http.calls[0].init, 'authorization')).toBe('Bearer ghu_ana');
  });

  it('reports a plain member and a pending invitation as what they are, never as an owner', async () => {
    await expect(
      build([{ body: { state: 'active', role: 'member' } }]).adapter.readOrganizationMembership(
        AUTHORIZATION,
        'acme-labs',
      ),
    ).resolves.toEqual({ active: true, admin: false });
    await expect(
      build([{ body: { state: 'pending', role: 'admin' } }]).adapter.readOrganizationMembership(
        AUTHORIZATION,
        'acme-labs',
      ),
    ).resolves.toEqual({ active: false, admin: true });
  });

  it.each([
    ['403, the App without Members: read', 403, 'Resource not accessible by integration'],
    ['404, not a member at all', 404, 'Not Found'],
  ])('answers null on %s', async (_case, status, message) => {
    const { adapter } = build([{ status, body: { message } }]);

    await expect(
      adapter.readOrganizationMembership(AUTHORIZATION, 'acme-labs'),
    ).resolves.toBeNull();
  });

  it('answers a rate limit as GITHUB_015, not as a missing membership', async () => {
    const { adapter } = build([
      { status: 403, body: { message: 'You have exceeded a secondary rate limit.' } },
    ]);

    await expect(
      adapter.readOrganizationMembership(AUTHORIZATION, 'acme-labs'),
    ).rejects.toMatchObject({ code: 'GITHUB_015' });
  });

  it('lets any other failure through as itself, never as a missing membership', async () => {
    const { adapter } = build([{ status: 500, body: { message: 'Server Error' } }]);

    await expect(
      adapter.readOrganizationMembership(AUTHORIZATION, 'acme-labs'),
    ).rejects.toMatchObject({ code: 'GITHUB_009', extensions: { upstreamStatus: 500 } });
  });
});

describe('GitHub’s rate limit', () => {
  const inAMinute = () => String(Math.floor(Date.now() / 1000) + 60);

  it('reports an exhausted limit as GITHUB_015, not as the 403 the call site expected', async () => {
    // A 403 on this route means "suspended installation". Read as that, a rate
    // limit would tell the person to reinstall the App.
    const { adapter } = build([
      TOKEN_ANSWER,
      {
        status: 403,
        body: { message: 'API rate limit exceeded for installation ID 45678901.' },
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': inAMinute() },
      },
    ]);

    await expect(adapter.listInstallationRepositories(45678901)).rejects.toMatchObject({
      code: 'GITHUB_015',
      extensions: { upstream: 'GitHub', retryAfterSeconds: expect.any(Number) },
    });
  });

  it('recognises a secondary limit from GitHub’s sentence when no header says so', async () => {
    const { adapter } = build([
      TOKEN_ANSWER,
      { status: 403, body: { message: 'You have exceeded a secondary rate limit.' } },
    ]);

    await expect(adapter.listInstallationRepositories(45678901)).rejects.toMatchObject({
      code: 'GITHUB_015',
    });
  });

  it('stops asking GitHub until the reset once a call spent the last request', async () => {
    const { adapter, http } = build([
      TOKEN_ANSWER,
      {
        body: { repositories: [REPOSITORY] },
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': inAMinute() },
      },
      TOKEN_ANSWER,
    ]);

    await expect(adapter.listInstallationRepositories(45678901)).resolves.toMatchObject({
      items: [{ githubRepoId: REPOSITORY.id }],
    });
    await expect(adapter.listInstallationRepositories(45678901)).rejects.toMatchObject({
      code: 'GITHUB_015',
    });
    // The second listing minted its token (the App's own budget) and never sent the read.
    expect(http.calls.map((call) => new URL(call.url).pathname)).toEqual([
      '/app/installations/45678901/access_tokens',
      '/installation/repositories',
      '/app/installations/45678901/access_tokens',
    ]);
  });

  it('counts every token of an installation against one budget, across both adapters', async () => {
    // The pull-requests adapter is refused on the installation's token; the App
    // adapter's next read of that installation, with a freshly minted token,
    // must not be sent.
    const http = fakeFetch([
      {
        status: 403,
        body: { message: 'API rate limit exceeded for installation ID 45678901.' },
        headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': inAMinute() },
      },
      TOKEN_ANSWER,
    ]);
    const client = new GithubHttp(configWith(), http.impl);
    const pulls = new GithubPullsAdapter(client);
    const rest = new GithubRestAdapter(
      configWith(),
      new CapabilitiesService({ github_app: true }),
      client,
      new FakeClock(Time.fromDate(NOW)),
    );

    await expect(
      pulls.listPullRequests(
        { token: 'ghs_held', bucket: 'installation:45678901' },
        'acme-labs/oppenheimer',
        'open',
        1,
      ),
    ).rejects.toMatchObject({ code: 'GITHUB_015' });
    await expect(rest.listInstallationRepositories(45678901)).rejects.toMatchObject({
      code: 'GITHUB_015',
    });
    expect(http.calls.map((call) => new URL(call.url).pathname)).toEqual([
      '/repos/acme-labs/oppenheimer/pulls',
      '/app/installations/45678901/access_tokens',
    ]);
  });
});

describe('turning on auto-merge', () => {
  const credential = { token: 'user-token', bucket: 'user:1' as const };
  const enable = (answer: Answer) =>
    new GithubPullsAdapter(new GithubHttp(configWith(), fakeFetch([answer]).impl)).enableAutoMerge(
      credential,
      'PR_node',
      'squash',
      'abc123',
    );

  it('answers true when GraphQL reports no error', async () => {
    await expect(enable({ body: { data: { enablePullRequestAutoMerge: {} } } })).resolves.toBe(
      true,
    );
  });

  it('answers false for GitHub’s expected refusal: not allowed here, or mergeable now', async () => {
    await expect(
      enable({
        body: {
          errors: [
            { type: 'UNPROCESSABLE', message: 'Auto merge is not allowed for this repository' },
          ],
        },
      }),
    ).resolves.toBe(false);
  });

  it('answers a rate limit as GITHUB_015 and any other error as GITHUB_009, never as waiting', async () => {
    await expect(
      enable({ body: { errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] } }),
    ).rejects.toMatchObject({ code: 'GITHUB_015' });
    await expect(
      enable({ body: { errors: [{ type: 'FORBIDDEN', message: 'Resource not accessible' }] } }),
    ).rejects.toMatchObject({ code: 'GITHUB_009' });
  });
});

describe('reading a head’s checks', () => {
  const credential = { token: 'inst-token', bucket: 'installation:1' as const };

  it('names each failing check run and commit status, with its link and a cut summary', async () => {
    const http = fakeFetch([
      {
        body: {
          check_runs: [
            { name: 'build', status: 'completed', conclusion: 'success' },
            {
              name: 'unit',
              status: 'completed',
              conclusion: 'failure',
              details_url: 'https://ci.example/runs/9',
              output: { title: '2 tests failed', summary: 'x'.repeat(2_000) },
            },
            { name: 'e2e', status: 'in_progress', conclusion: null },
          ],
        },
      },
      {
        body: {
          statuses: [
            {
              state: 'failure',
              context: 'deploy/preview',
              target_url: null,
              description: 'Build broke',
            },
          ],
        },
      },
    ]);
    const checks = await new GithubPullsAdapter(new GithubHttp(configWith(), http.impl)).readChecks(
      credential,
      'acme/api',
      'abc123',
    );
    expect(checks).toMatchObject({ state: 'failing', total: 4, passed: 1, failed: 2, pending: 1 });
    expect(checks.failing).toEqual([
      {
        name: 'unit',
        url: 'https://ci.example/runs/9',
        title: '2 tests failed',
        summary: 'x'.repeat(600),
      },
      { name: 'deploy/preview', url: null, title: 'Build broke', summary: null },
    ]);
  });
});

describe('issues', () => {
  const credential = { token: 'ghs_held', bucket: 'installation:45678901' as const };
  const ISSUE = {
    number: 7,
    title: 'The wallet forgets its tokens',
    html_url: 'https://github.com/acme-labs/oppenheimer/issues/7',
    state: 'open',
    user: { login: 'ana' },
    body: 'Steps…',
    labels: [{ name: 'bug' }, 'p1'],
    assignees: [{ login: 'jordi' }],
    comments: 2,
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-10-02T00:00:00Z',
    closed_at: null,
  };
  const adapterOver = (answers: Answer[]) => {
    const http = fakeFetch(answers);
    return { pulls: new GithubIssuesAdapter(new GithubHttp(configWith(), http.impl)), http };
  };

  it('lists issues with the filter in the query and leaves out the pull requests GitHub lists among them', async () => {
    const { pulls, http } = adapterOver([
      { body: [ISSUE, { ...ISSUE, number: 8, pull_request: { url: 'x' } }] },
    ]);

    const issues = await pulls.listIssues(
      credential,
      'acme-labs/oppenheimer',
      { state: 'open', labels: ['bug', 'p1'], assignee: 'jordi', creator: null },
      1,
    );

    expect(issues.items.map((issue) => issue.number)).toEqual([7]);
    expect(issues.items[0]).toMatchObject({
      labels: ['bug', 'p1'],
      assignees: ['jordi'],
      authorLogin: 'ana',
    });
    const url = new URL(http.calls[0]?.url ?? '');
    expect(url.pathname).toBe('/repos/acme-labs/oppenheimer/issues');
    expect(url.searchParams.get('labels')).toBe('bug,p1');
    expect(url.searchParams.get('assignee')).toBe('jordi');
    expect(url.searchParams.has('creator')).toBe(false);
  });

  it('reads on past a page of pull requests until it has the issues asked for, and no further', async () => {
    const next = 'https://api.github.com/repos/acme-labs/oppenheimer/issues?page=2';
    const { pulls, http } = adapterOver([
      {
        body: [1, 2, 3].map((number) => ({ ...ISSUE, number, pull_request: {} })),
        link: `<${next}>; rel="next"`,
      },
      { body: [ISSUE, { ...ISSUE, number: 8 }], link: `<${next}3>; rel="next"` },
    ]);

    const issues = await pulls.listIssues(
      credential,
      'acme-labs/oppenheimer',
      { state: 'open', labels: [], assignee: null, creator: null },
      2,
    );

    expect(issues.items.map((issue) => issue.number)).toEqual([7, 8]);
    expect(http.calls).toHaveLength(2);
  });

  it('answers a pull request’s number as GITHUB_016, as one that does not exist', async () => {
    const { pulls } = adapterOver([
      { body: { ...ISSUE, pull_request: { url: 'x' } } },
      { status: 404, body: { message: 'Not Found' } },
    ]);

    await expect(pulls.readIssue(credential, 'acme-labs/oppenheimer', 7)).rejects.toMatchObject({
      code: 'GITHUB_016',
    });
    await expect(pulls.readIssue(credential, 'acme-labs/oppenheimer', 9)).rejects.toMatchObject({
      code: 'GITHUB_016',
    });
  });

  it('answers GitHub refusing the issues (no Issues permission on the App) as GITHUB_017, not a suspended installation', async () => {
    const { pulls, http } = adapterOver([
      { status: 403, body: { message: 'Resource not accessible by integration' } },
    ]);

    await expect(
      pulls.createIssue({ token: 'user-token', bucket: 'user:1' }, 'acme-labs/oppenheimer', {
        title: 'A bug',
        labels: [],
        assignees: [],
      }),
    ).rejects.toMatchObject({ code: 'GITHUB_017' });
    expect(http.calls[0]?.init.method).toBe('POST');
    expect(JSON.parse(String(http.calls[0]?.init.body))).toEqual({ title: 'A bug' });
  });
});
