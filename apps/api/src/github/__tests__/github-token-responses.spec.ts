import {
  type CallHandler,
  type ExecutionContext,
  type INestApplication,
  VersioningType,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { CqrsModule } from '@nestjs/cqrs';
import { Test } from '@nestjs/testing';
import { emptyScope } from '@oppenheimer/backend-authz';
import { AllExceptionsFilter, AppError, Clock, FakeClock, Time } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { ZodValidationPipe } from 'nestjs-zod';
import { Option } from 'oxide.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { ApiAuthGuard } from '../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../auth/guards/policies.guard';
import { ACCESS_SCOPE_KEY } from '../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../authz/interceptors/access-scope.interceptor';
import { GithubTokenResolver } from '../application/credentials/github-token.resolver';
import { AddGithubTokenCommandHandler } from '../commands/add-github-token/add-github-token.command-handler';
import { AddGithubTokenHttpController } from '../commands/add-github-token/add-github-token.http.controller';
import { CheckGithubTokenCommandHandler } from '../commands/check-github-token/check-github-token.command-handler';
import { CheckGithubTokenHttpController } from '../commands/check-github-token/check-github-token.http.controller';
import { RenameGithubTokenCommandHandler } from '../commands/rename-github-token/rename-github-token.command-handler';
import { RenameGithubTokenHttpController } from '../commands/rename-github-token/rename-github-token.http.controller';
import type { GithubTokenRecord } from '../database/github-token.repository.port';
import { GithubErrors } from '../domain/github.errors';
import { GithubTokenResponseMapper } from '../dtos/github-token-response.mapper';
import { GITHUB_TOKEN_REPOSITORY, GITHUB_TOKENS, USER_TOKEN_SEALER } from '../github.di-tokens';
import type { GithubTokenInspection, GithubTokensPort } from '../infrastructure/github-tokens.port';
import type { UserTokenSealerPort } from '../infrastructure/user-token-sealer.port';
import { FindGithubTokenQueryHandler } from '../queries/find-github-token/find-github-token.query-handler';
import { FindGithubTokensHttpController } from '../queries/find-github-tokens/find-github-tokens.http.controller';
import { FindGithubTokensQueryHandler } from '../queries/find-github-tokens/find-github-tokens.query-handler';
import { githubTokenRepositoryFake } from './github-ports.spec-support';

/**
 * What the routes that answer a person's own GitHub token send, over HTTP:
 * adding, checking and renaming one, and the list. What breaks it: the secret
 * or an archived repository on the wire, a null field dropped or a date sent
 * another way, another token answered than the one asked about, or a missing
 * token answered as anything but its 404.
 */

const NOW = new Date('2026-12-01T12:00:00.000Z');
const OTHER = '22222222-2222-4222-8222-222222222222';
const TOKEN = '33333333-3333-4333-8333-333333333333';
const MISSING = '44444444-4444-4444-8444-444444444444';
const SECRET = 'github_pat_not_a_real_secret';

const repository = (githubRepoId: number, fullName: string, archived = false) => ({
  githubRepoId,
  name: fullName.split('/')[1] ?? fullName,
  fullName,
  defaultBranch: 'main',
  private: true,
  archived,
});

const inspection = (): GithubTokenInspection => ({
  kind: 'fine_grained',
  githubUserId: 583231,
  login: 'ana-dev',
  scopes: null,
  expiresAt: new Date('2027-01-24T00:00:00.000Z'),
  repositories: [
    { ...repository(7, 'acme-labs/billing'), pushedAt: null },
    { ...repository(8, 'acme-labs/old', true), pushedAt: null },
  ],
  stoppedShort: false,
});

const kept = (over: Partial<GithubTokenRecord> = {}): GithubTokenRecord => ({
  id: TOKEN,
  userId: testId('ana'),
  label: 'billing',
  kind: 'classic',
  githubUserId: 583231,
  login: 'ana-dev',
  tokenSealed: Buffer.from(SECRET),
  scopes: 'repo, read:org',
  expiresAt: null,
  repositories: [repository(7, 'acme-labs/billing')],
  stoppedShort: false,
  checkedAt: new Date('2026-11-01T00:00:00.000Z'),
  refusedAt: null,
  createdAt: new Date('2026-10-01T00:00:00.000Z'),
  ...over,
});

/** The person's tokens in memory, answered to that person only. */
function tokensOf(rows: GithubTokenRecord[]) {
  const own = (userId: UserId, id: string) =>
    rows.find((row) => row.userId === userId && row.id === id);
  return githubTokenRepositoryFake({
    findOwn: async (userId) => rows.filter((row) => row.userId === userId),
    findOneOwn: async (userId, id) => Option(own(userId, id)),
    insert: async (token) => {
      if (rows.some((row) => row.userId === token.userId && row.label === token.label)) {
        return 'label_taken';
      }
      rows.push({ ...token, id: TOKEN, createdAt: NOW, refusedAt: null });
      return { id: TOKEN };
    },
    relabel: async (userId, id, label) => {
      const row = own(userId, id);
      if (row) row.label = label;
      return row !== undefined;
    },
    recordCheck: async (userId, id, check) => {
      const row = own(userId, id);
      if (row) Object.assign(row, check, { refusedAt: null });
      return row !== undefined;
    },
    recordRefusal: async (userId, id, at) => {
      const row = own(userId, id);
      if (row) row.refusedAt = at;
    },
  });
}

const sealer: UserTokenSealerPort = {
  isConfigured: () => true,
  seal: (plaintext) => Buffer.from(plaintext),
  open: (sealed) => sealed.toString(),
};

describe('a person’s GitHub token over HTTP', () => {
  let app: INestApplication;
  let url: string;
  let rows: GithubTokenRecord[];
  let inspect: GithubTokensPort['inspect'];

  beforeEach(async () => {
    rows = [
      kept({ id: OTHER, label: 'older', createdAt: new Date('2026-09-01T00:00:00.000Z') }),
      kept({ id: MISSING, userId: testId('bruno') }),
    ];
    inspect = async () => inspection();
    const github: GithubTokensPort = { inspect: (token) => inspect(token) };
    const moduleRef = await Test.createTestingModule({
      imports: [CqrsModule, ConfigModule.forRoot({ ignoreEnvFile: true })],
      controllers: [
        FindGithubTokensHttpController,
        AddGithubTokenHttpController,
        CheckGithubTokenHttpController,
        RenameGithubTokenHttpController,
      ],
      providers: [
        { provide: Clock, useValue: new FakeClock(Time.fromDate(NOW)) },
        AddGithubTokenCommandHandler,
        CheckGithubTokenCommandHandler,
        RenameGithubTokenCommandHandler,
        FindGithubTokenQueryHandler,
        FindGithubTokensQueryHandler,
        GithubTokenResolver,
        GithubTokenResponseMapper,
        { provide: GITHUB_TOKEN_REPOSITORY, useValue: tokensOf(rows) },
        { provide: GITHUB_TOKENS, useValue: github },
        { provide: USER_TOKEN_SEALER, useValue: sealer },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    })
      .overrideGuard(ApiAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PoliciesGuard)
      .useValue({ canActivate: () => true })
      .overrideInterceptor(AccessScopeInterceptor)
      .useValue({
        intercept: (context: ExecutionContext, next: CallHandler) => {
          context.switchToHttp().getRequest()[ACCESS_SCOPE_KEY] = emptyScope(
            testId('ana'),
            testId('org-1'),
          );
          return next.handle();
        },
      })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new ZodValidationPipe());
    await app.listen(0, '127.0.0.1');
    url = `${await app.getUrl()}/api/v1/github/tokens`;
  });

  afterEach(async () => {
    await app?.close();
  });

  const send = (method: string, path: string, body?: object) =>
    fetch(`${url}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  const CHECKED =
    '"expiresAt":"2027-01-24T00:00:00.000Z","checkedAt":"2026-12-01T12:00:00.000Z","refusedAt":null,"usable":true,"repositories":[{"githubRepoId":7,"fullName":"acme-labs/billing","private":true}]';

  it('answers the token just added, with neither its secret nor its archived repositories', async () => {
    const response = await send('POST', '', { label: 'billing', token: SECRET });

    expect(response.status).toBe(201);
    expect(await response.text()).toBe(
      `{"id":"${TOKEN}","label":"billing","kind":"fine_grained","login":"ana-dev","scopes":null,${CHECKED},"stoppedShort":false,"createdAt":"2026-12-01T12:00:00.000Z"}`,
    );
  });

  it('answers the token just checked, with what GitHub said now', async () => {
    rows.push(kept({ refusedAt: new Date('2026-11-20T00:00:00.000Z') }));

    const response = await send('POST', `/${TOKEN}/check`);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(
      `{"id":"${TOKEN}","label":"billing","kind":"fine_grained","login":"ana-dev","scopes":null,${CHECKED},"stoppedShort":false,"createdAt":"2026-10-01T00:00:00.000Z"}`,
    );
  });

  it('answers the token just renamed, a refused one still unusable', async () => {
    rows.push(kept({ refusedAt: new Date('2026-11-20T00:00:00.000Z') }));

    const response = await send('PATCH', `/${TOKEN}`, { label: 'invoices' });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(
      `{"id":"${TOKEN}","label":"invoices","kind":"classic","login":"ana-dev","scopes":"repo, read:org","expiresAt":null,"checkedAt":"2026-11-01T00:00:00.000Z","refusedAt":"2026-11-20T00:00:00.000Z","usable":false,"repositories":[{"githubRepoId":7,"fullName":"acme-labs/billing","private":true}],"stoppedShort":false,"createdAt":"2026-10-01T00:00:00.000Z"}`,
    );
  });

  it('lists the person’s own tokens in the order they are kept', async () => {
    rows.push(kept({ expiresAt: new Date('2026-11-30T00:00:00.000Z') }));

    const response = await send('GET', '');

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject([
      { id: OTHER, label: 'older', usable: true },
      { id: TOKEN, label: 'billing', usable: false, expiresAt: '2026-11-30T00:00:00.000Z' },
    ]);
  });

  it('answers GitHub’s refusal of a checked token as its problem, not as the token', async () => {
    rows.push(kept());
    inspect = async () => {
      throw new AppError(GithubErrors.TOKEN_REFUSED);
    };

    const response = await send('POST', `/${TOKEN}/check`);

    expect(response.status).toBe(GithubErrors.TOKEN_REFUSED.httpStatus);
    expect(await response.json()).toMatchObject({ code: GithubErrors.TOKEN_REFUSED.code });
  });

  it.each([
    ['checking', 'POST', '/check', undefined],
    ['renaming', 'PATCH', '', { label: 'mine now' }],
  ])('answers 404 when %s somebody else’s token', async (_what, method, path, body) => {
    const response = await send(method, `/${MISSING}${path}`, body);

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      code: GithubErrors.TOKEN_NOT_FOUND.code,
      detail: `No GitHub token with id ${MISSING}`,
    });
  });

  it('answers 409 for a label already taken', async () => {
    const response = await send('POST', '', { label: 'older', token: SECRET });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'GITHUB_020' });
  });
});
