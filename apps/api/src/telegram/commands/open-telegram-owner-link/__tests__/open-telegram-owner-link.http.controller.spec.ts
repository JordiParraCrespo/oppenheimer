import 'reflect-metadata';
import {
  type CallHandler,
  type ExecutionContext,
  type INestApplication,
  VersioningType,
} from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { Test } from '@nestjs/testing';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AllExceptionsFilter } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiAuthGuard } from '../../../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../../../auth/guards/policies.guard';
import { ACCESS_SCOPE_KEY } from '../../../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../../../authz/interceptors/access-scope.interceptor';
import type { TelegramAccountRepositoryPort } from '../../../database/telegram-account.repository.port';
import {
  hashTelegramOwnerCode,
  TelegramAccountEntity,
} from '../../../domain/telegram-account.entity';
import { TELEGRAM_ACCOUNT_REPOSITORY } from '../../../telegram.di-tokens';
import { TelegramAccountMapper } from '../../../telegram-account.mapper';
import { OpenTelegramOwnerLinkCommandHandler } from '../open-telegram-owner-link.command-handler';
import { OpenTelegramOwnerLinkHttpController } from '../open-telegram-owner-link.http.controller';

/**
 * What the owner-link route puts on the wire: the `t.me` link with the one
 * code whose hash is kept, when it stops working, and nothing else of the
 * account; and its two refusals as the problem their code names, with no link
 * kept. Auth and the table are stood in for; claiming the link is
 * `telegram-owner.spec.ts`'s.
 */

const NOW = new Date('2026-10-26T12:00:00.000Z');
const SOMEONE_ELSES = '6f1c2f5e-0a55-4a0e-9a8f-1f6f3f0f7a03';

const SCOPE: AccessScope = {
  userId: 'ana',
  organizationId: 'org-acme',
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const unexpected = (call: string) => (): never => {
  throw new Error(`unexpected call: ${call}`);
};

function linkedAccount(username?: string): TelegramAccountEntity {
  const account = TelegramAccountEntity.link({
    organizationId: 'org-acme',
    userId: SCOPE.userId,
    hostId: 'host-1',
    label: 'Shop',
  });
  if (username) account.report({ state: 'connected', botId: '7012345678', username });
  return account;
}

describe('POST /v1/telegram/accounts/:id/owner-link', () => {
  let app: INestApplication | undefined;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    vi.useRealTimers();
  });

  async function serve(account: TelegramAccountEntity) {
    const savedHashes: (string | null)[] = [];
    const accounts: TelegramAccountRepositoryPort = {
      findOwnById: async (scope, id) =>
        scope.userId === account.userId && id === account.id ? Some(account) : None,
      saveOwnerLink: async (saved) => {
        savedHashes.push(saved.ownerLinkCodeHash);
      },
      findAllOwn: unexpected('findAllOwn'),
      findByHostForSystem: unexpected('findByHostForSystem'),
      findByIdForSystem: unexpected('findByIdForSystem'),
      insert: unexpected('insert'),
      save: unexpected('save'),
      saveAnswering: unexpected('saveAnswering'),
      saveOwner: unexpected('saveOwner'),
      delete: unexpected('delete'),
    };
    const moduleRef = await Test.createTestingModule({
      imports: [CqrsModule.forRoot()],
      controllers: [OpenTelegramOwnerLinkHttpController],
      providers: [
        OpenTelegramOwnerLinkCommandHandler,
        TelegramAccountMapper,
        { provide: TELEGRAM_ACCOUNT_REPOSITORY, useValue: accounts },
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
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0);
    const root = `${(await app.getUrl()).replace('[::1]', '127.0.0.1')}/api/v1/telegram/accounts`;

    const open = async (id: string) => {
      const response = await fetch(`${root}/${id}/owner-link`, { method: 'POST' });
      return { status: response.status, body: await response.json() };
    };
    return { open, savedHashes };
  }

  it('answers the link and when it stops working, and nothing else', async () => {
    const account = linkedAccount('shop_helper_bot');
    const { open, savedHashes } = await serve(account);

    const { status, body } = await open(account.id);

    expect(status).toBe(201);
    expect(body).toEqual({
      url: expect.stringMatching(/^https:\/\/t\.me\/shop_helper_bot\?start=[\w-]{22}$/),
      expiresAt: '2026-10-26T12:10:00.000Z',
    });
    const code = new URL(body.url).searchParams.get('start') ?? '';
    expect(savedHashes).toEqual([hashTelegramOwnerCode(code)]);
  });

  it('answers a Telegram bot that is not the caller’s as TELEGRAM_001', async () => {
    const { open, savedHashes } = await serve(linkedAccount('shop_helper_bot'));

    expect(await open(SOMEONE_ELSES)).toMatchObject({
      status: 404,
      body: { status: 404, code: 'TELEGRAM_001' },
    });
    expect(savedHashes).toEqual([]);
  });

  it('refuses a bot its host has not checked yet with TELEGRAM_007', async () => {
    const account = linkedAccount();
    const { open, savedHashes } = await serve(account);

    expect(await open(account.id)).toMatchObject({
      status: 409,
      body: { status: 409, code: 'TELEGRAM_007' },
    });
    expect(savedHashes).toEqual([]);
  });
});
