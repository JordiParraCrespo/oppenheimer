import 'reflect-metadata';
import {
  type CallHandler,
  type ExecutionContext,
  type INestApplication,
  VersioningType,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';
import { Test } from '@nestjs/testing';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AllExceptionsFilter, SanitizePipe } from '@oppenheimer/backend-core';
import { ZodValidationPipe } from 'nestjs-zod';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiAuthGuard } from '../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../auth/guards/policies.guard';
import { ACCESS_SCOPE_KEY } from '../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../authz/interceptors/access-scope.interceptor';
import { GithubTokenResolver } from '../application/github-token.resolver';
import { AddGithubTokenCommandHandler } from '../commands/add-github-token/add-github-token.command-handler';
import { AddGithubTokenHttpController } from '../commands/add-github-token/add-github-token.http.controller';
import { CheckGithubTokenCommandHandler } from '../commands/check-github-token/check-github-token.command-handler';
import { CheckGithubTokenHttpController } from '../commands/check-github-token/check-github-token.http.controller';
import { RenameGithubTokenCommandHandler } from '../commands/rename-github-token/rename-github-token.command-handler';
import { RenameGithubTokenHttpController } from '../commands/rename-github-token/rename-github-token.http.controller';
import type {
  GithubTokenRecord,
  GithubTokenRepositoryPort,
} from '../database/github-token.repository.port';
import { GITHUB_TOKEN_REPOSITORY, GITHUB_TOKENS, USER_TOKEN_SEALER } from '../github.di-tokens';
import { GithubTokenMapper } from '../github-token.mapper';
import { GithubHttp } from '../infrastructure/github-http.adapter';
import { GithubTokensAdapter } from '../infrastructure/github-tokens.adapter';
import type { UserTokenSealerPort } from '../infrastructure/user-token-sealer.port';
import { FindGithubTokensHttpController } from '../queries/find-github-tokens/find-github-tokens.http.controller';
import { FindGithubTokensQueryHandler } from '../queries/find-github-tokens/find-github-tokens.query-handler';

/**
 * What the token routes put on the wire, from the request to GitHub's recorded
 * answers and back: the whole body of an added, checked, renamed and listed
 * token, its empty fields as null, archived repositories left out, the secret
 * in none of them, and each refusal as the problem its code names. Only auth,
 * the table and GitHub's `fetch` are stood in for; the SQL is
 * `github-tokens.integration.spec.ts`'s.
 */

const NOW = new Date('2026-10-26T12:00:00.000Z');
const NEW_TOKEN = '6f1c2f5e-0a55-4a0e-9a8f-1f6f3f0f7a01';
const KEPT_TOKEN = '6f1c2f5e-0a55-4a0e-9a8f-1f6f3f0f7a02';
const BRUNOS_TOKEN = '6f1c2f5e-0a55-4a0e-9a8f-1f6f3f0f7a03';
const SECRET = 'github_pat_11AAAASECRET';

const SCOPE: AccessScope = {
  userId: 'ana',
  organizationId: 'org-acme',
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function kept(overrides: Partial<GithubTokenRecord> = {}): GithubTokenRecord {
  return {
    id: KEPT_TOKEN,
    userId: SCOPE.userId,
    label: 'acme: billing',
    kind: 'classic',
    githubUserId: 583231,
    login: 'ana-dev',
    tokenSealed: Buffer.from('sealed:ghp_keptSECRETkeptSECRET'),
    scopes: 'repo, read:org',
    expiresAt: new Date('2026-10-01T00:00:00.000Z'),
    repositories: [],
    checkedAt: new Date('2026-09-01T00:00:00.000Z'),
    refusedAt: new Date('2026-10-02T00:00:00.000Z'),
    createdAt: new Date('2026-08-01T00:00:00.000Z'),
    ...overrides,
  };
}

const unexpected = (call: string) => (): never => {
  throw new Error(`unexpected call: ${call}`);
};

/** The table in memory: a person's own rows, and one label each. */
function tokenTable(rows: GithubTokenRecord[]): GithubTokenRepositoryPort {
  const own = (userId: string, id: string) =>
    rows.find((row) => row.userId === userId && row.id === id);
  const labelTaken = (userId: string, label: string, id?: string) =>
    rows.some((row) => row.userId === userId && row.label === label && row.id !== id);
  return {
    findOwn: async (userId) => rows.filter((row) => row.userId === userId),
    findOneOwn: async (userId, id) => own(userId, id) ?? null,
    insert: async (token) => {
      if (labelTaken(token.userId, token.label)) return 'label_taken';
      rows.push({ ...token, id: NEW_TOKEN, createdAt: NOW, refusedAt: null });
      return { id: NEW_TOKEN };
    },
    relabel: async (userId, id, label) => {
      const row = own(userId, id);
      if (!row) return false;
      if (labelTaken(userId, label, id)) return 'label_taken';
      row.label = label;
      return true;
    },
    recordCheck: async (userId, id, check) => {
      const row = own(userId, id);
      if (!row) return false;
      Object.assign(row, check, { refusedAt: null });
      return true;
    },
    recordRefusal: async (userId, id, at) => {
      const row = own(userId, id);
      if (row) row.refusedAt = at;
    },
    delete: unexpected('delete'),
    findPins: unexpected('findPins'),
    pin: unexpected('pin'),
    unpin: unexpected('unpin'),
  };
}

const githubRepository = (id: number, fullName: string, archived = false) => ({
  id,
  name: fullName.split('/')[1],
  full_name: fullName,
  default_branch: 'main',
  private: true,
  archived,
  pushed_at: '2026-10-20T08:00:00Z',
});

/** GitHub's answers to `GET /user` and `GET /user/repos`, as recorded. */
const accepted = (headers: Record<string, string> = {}) => ({
  '/user': () => Response.json({ id: 583231, login: 'ana-dev' }, { headers }),
  '/user/repos': () =>
    Response.json([
      githubRepository(7, 'acme-labs/billing'),
      githubRepository(8, 'acme-labs/attic', true),
    ]),
});
const refusing = (status: number, message: string) => ({
  '/user': () => Response.json({ message }, { status }),
});

describe('the GitHub token routes', () => {
  let app: INestApplication | undefined;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    vi.useRealTimers();
  });

  /** The routes over these rows and GitHub answers; a GitHub path without one fails the read. */
  async function serve(options: {
    rows?: GithubTokenRecord[];
    github?: Partial<Record<string, () => Response>>;
    configured?: boolean;
  }) {
    const asked: string[] = [];
    const github: typeof globalThis.fetch = async (input) => {
      const { pathname } = new URL(input instanceof Request ? input.url : input);
      asked.push(pathname);
      const answer = options.github?.[pathname];
      if (!answer) throw new Error(`unexpected GitHub request: ${pathname}`);
      return answer();
    };
    const sealer: UserTokenSealerPort = {
      isConfigured: () => options.configured ?? true,
      seal: (plaintext) => Buffer.from(`sealed:${plaintext}`),
      open: (sealed) => sealed.toString().replace(/^sealed:/, ''),
    };
    const rows = options.rows ?? [];
    const moduleRef = await Test.createTestingModule({
      imports: [CqrsModule.forRoot()],
      controllers: [
        AddGithubTokenHttpController,
        CheckGithubTokenHttpController,
        RenameGithubTokenHttpController,
        FindGithubTokensHttpController,
      ],
      providers: [
        AddGithubTokenCommandHandler,
        CheckGithubTokenCommandHandler,
        RenameGithubTokenCommandHandler,
        FindGithubTokensQueryHandler,
        GithubTokenResolver,
        GithubTokenMapper,
        { provide: GITHUB_TOKEN_REPOSITORY, useValue: tokenTable(rows) },
        {
          provide: GITHUB_TOKENS,
          useValue: new GithubTokensAdapter(new GithubHttp(new ConfigService({}), github)),
        },
        { provide: USER_TOKEN_SEALER, useValue: sealer },
      ],
    })
      .overrideGuard(ApiAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PoliciesGuard)
      .useValue({ canActivate: () => true })
      .overrideInterceptor(AccessScopeInterceptor)
      .useValue({
        intercept: (context: ExecutionContext, next: CallHandler) => {
          context.switchToHttp().getRequest()[ACCESS_SCOPE_KEY] = SCOPE;
          return next.handle();
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new SanitizePipe(), new ZodValidationPipe());
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0);
    const root = `${(await app.getUrl()).replace('[::1]', '127.0.0.1')}/api/v1/github/tokens`;

    const call = async (method: string, path = '', body?: unknown) => {
      const response = await fetch(`${root}${path}`, {
        method,
        ...(body === undefined
          ? {}
          : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
      });
      const text = await response.text();
      expect(text).not.toMatch(/SECRET|sealed/i);
      return { status: response.status, body: JSON.parse(text) as unknown };
    };
    return { call, asked, rows };
  }

  it('answers an added token whole: empty fields null, archived repositories left out', async () => {
    const { call } = await serve({ github: accepted() });

    const answer = await call('POST', '', { label: 'acme: billing', token: SECRET });

    expect(answer).toEqual({
      status: 201,
      body: {
        id: NEW_TOKEN,
        label: 'acme: billing',
        kind: 'fine_grained',
        login: 'ana-dev',
        scopes: null,
        expiresAt: null,
        checkedAt: '2026-10-26T12:00:00.000Z',
        refusedAt: null,
        usable: true,
        repositories: [{ githubRepoId: 7, fullName: 'acme-labs/billing', private: true }],
        createdAt: '2026-10-26T12:00:00.000Z',
      },
    });
  });

  it('answers a checked token with what GitHub says now, its refusal cleared', async () => {
    const { call } = await serve({
      rows: [kept({ id: NEW_TOKEN, label: 'another' }), kept()],
      github: accepted({
        'x-oauth-scopes': 'repo',
        'github-authentication-token-expiration': '2027-01-24 09:00:00 UTC',
      }),
    });

    expect(await call('POST', `/${KEPT_TOKEN}/check`)).toEqual({
      status: 200,
      body: {
        id: KEPT_TOKEN,
        label: 'acme: billing',
        kind: 'classic',
        login: 'ana-dev',
        scopes: 'repo',
        expiresAt: '2027-01-24T09:00:00.000Z',
        checkedAt: '2026-10-26T12:00:00.000Z',
        refusedAt: null,
        usable: true,
        repositories: [{ githubRepoId: 7, fullName: 'acme-labs/billing', private: true }],
        createdAt: '2026-08-01T00:00:00.000Z',
      },
    });
  });

  it('answers a renamed token, still refused and expired, without asking GitHub', async () => {
    const { call, asked } = await serve({
      rows: [kept({ id: NEW_TOKEN, label: 'another' }), kept()],
    });

    expect(await call('PATCH', `/${KEPT_TOKEN}`, { label: 'acme: old' })).toEqual({
      status: 200,
      body: {
        id: KEPT_TOKEN,
        label: 'acme: old',
        kind: 'classic',
        login: 'ana-dev',
        scopes: 'repo, read:org',
        expiresAt: '2026-10-01T00:00:00.000Z',
        checkedAt: '2026-09-01T00:00:00.000Z',
        refusedAt: '2026-10-02T00:00:00.000Z',
        usable: false,
        repositories: [],
        createdAt: '2026-08-01T00:00:00.000Z',
      },
    });
    expect(asked).toEqual([]);
  });

  it('lists only the caller’s own tokens, each in the same shape', async () => {
    const { call } = await serve({
      rows: [
        kept(),
        kept({ id: BRUNOS_TOKEN, userId: 'bruno' }),
        kept({ id: NEW_TOKEN, label: 'live', expiresAt: null, refusedAt: null }),
      ],
    });

    const { status, body } = await call('GET');

    expect(status).toBe(200);
    expect(body).toEqual([
      expect.objectContaining({ id: KEPT_TOKEN, usable: false }),
      expect.objectContaining({ id: NEW_TOKEN, label: 'live', expiresAt: null, usable: true }),
    ]);
  });

  it('refuses a token GitHub does not accept with GITHUB_018, and keeps nothing', async () => {
    const { call, rows } = await serve({ github: refusing(401, 'Bad credentials') });

    expect(await call('POST', '', { label: 'typo', token: SECRET })).toMatchObject({
      status: 422,
      body: { status: 422, code: 'GITHUB_018' },
    });
    expect(rows).toEqual([]);
  });

  it('answers a check GitHub refuses with GITHUB_018, and marks the token', async () => {
    const { call, rows } = await serve({
      rows: [kept({ refusedAt: null })],
      github: refusing(401, 'Bad credentials'),
    });

    expect(await call('POST', `/${KEPT_TOKEN}/check`)).toMatchObject({
      status: 422,
      body: { status: 422, code: 'GITHUB_018' },
    });
    expect(rows[0]?.refusedAt).toEqual(NOW);
  });

  it('answers GitHub failing with GITHUB_009, and leaves the token as it was', async () => {
    const { call, rows } = await serve({
      rows: [kept({ refusedAt: null })],
      github: refusing(500, 'Server error'),
    });

    expect(await call('POST', `/${KEPT_TOKEN}/check`)).toMatchObject({
      status: 502,
      body: { status: 502, code: 'GITHUB_009' },
    });
    expect(rows).toEqual([kept({ refusedAt: null })]);
  });

  it('refuses a label the caller already uses with GITHUB_020, added or renamed', async () => {
    const rows = [kept(), kept({ id: NEW_TOKEN, label: 'another' })];
    const { call } = await serve({ rows, github: accepted() });
    const taken = { status: 409, body: { status: 409, code: 'GITHUB_020' } };

    expect(await call('POST', '', { label: 'another', token: SECRET })).toMatchObject(taken);
    expect(await call('PATCH', `/${KEPT_TOKEN}`, { label: 'another' })).toMatchObject(taken);
    expect(rows.map((row) => row.label)).toEqual(['acme: billing', 'another']);
  });

  it('answers somebody else’s token as GITHUB_019, checked or renamed', async () => {
    const { call, asked, rows } = await serve({
      rows: [kept({ id: BRUNOS_TOKEN, userId: 'bruno' })],
    });
    const missing = { status: 404, body: { status: 404, code: 'GITHUB_019' } };

    expect(await call('POST', `/${BRUNOS_TOKEN}/check`)).toMatchObject(missing);
    expect(await call('PATCH', `/${BRUNOS_TOKEN}`, { label: 'mine now' })).toMatchObject(missing);
    expect(asked).toEqual([]);
    expect(rows).toEqual([kept({ id: BRUNOS_TOKEN, userId: 'bruno' })]);
  });

  it('refuses to add or check with GITHUB_021 when the server has no key', async () => {
    const { call, asked } = await serve({ rows: [kept()], configured: false });
    const unconfigured = { status: 503, body: { status: 503, code: 'GITHUB_021' } };

    expect(await call('POST', '', { label: 'new', token: SECRET })).toMatchObject(unconfigured);
    expect(await call('POST', `/${KEPT_TOKEN}/check`)).toMatchObject(unconfigured);
    expect(asked).toEqual([]);
  });
});
