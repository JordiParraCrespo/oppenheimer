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
import { AllExceptionsFilter } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiAuthGuard } from '../../auth/guards/api-auth.guard';
import { PoliciesGuard } from '../../auth/guards/policies.guard';
import { ACCESS_SCOPE_KEY } from '../../authz/decorators/current-access-scope.decorator';
import { AccessScopeInterceptor } from '../../authz/interceptors/access-scope.interceptor';
import { OpenTelegramOwnerLinkCommandHandler } from '../commands/open-telegram-owner-link/open-telegram-owner-link.command-handler';
import { OpenTelegramOwnerLinkHttpController } from '../commands/open-telegram-owner-link/open-telegram-owner-link.http.controller';
import type { TelegramAccountRepositoryPort } from '../database/telegram-account.repository.port';
import { TelegramAccountEntity } from '../domain/telegram-account.entity';
import { TELEGRAM_ACCOUNT_REPOSITORY } from '../telegram.di-tokens';
import { TelegramAccountMapper } from '../telegram-account.mapper';

/**
 * The one-time owner link over HTTP: its address and when it stops working,
 * and nothing else. What breaks it: a field lost or added (the code's hash,
 * the account), the date sent another way, or a bot with no link answered as
 * anything but its problem.
 */

const NOW = new Date('2026-12-01T12:00:00.000Z');
const MISSING = '44444444-4444-4444-8444-444444444444';

const unexpected = (call: string) => (): never => {
  throw new Error(`Unexpected call: ${call}`);
};

function linked(): TelegramAccountEntity {
  return TelegramAccountEntity.link({
    organizationId: 'org-1',
    userId: 'ana',
    hostId: 'host-1',
    label: 'Shop',
  });
}

function accountsOf(account: TelegramAccountEntity): TelegramAccountRepositoryPort {
  return {
    findOwnById: async (scope, id) =>
      id === account.id && scope.userId === account.userId ? Some(account) : None,
    saveOwnerLink: async () => {},
    findAllOwn: unexpected('findAllOwn'),
    findByHostForSystem: unexpected('findByHostForSystem'),
    findByIdForSystem: unexpected('findByIdForSystem'),
    insert: unexpected('insert'),
    save: unexpected('save'),
    saveAnswering: unexpected('saveAnswering'),
    delete: unexpected('delete'),
    saveOwner: unexpected('saveOwner'),
  };
}

describe('POST /telegram/accounts/:id/owner-link', () => {
  let app: INestApplication;
  let account: TelegramAccountEntity;
  let open: (id: string) => Promise<Response>;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    account = linked();
    const moduleRef = await Test.createTestingModule({
      imports: [CqrsModule, ConfigModule.forRoot({ ignoreEnvFile: true })],
      controllers: [OpenTelegramOwnerLinkHttpController],
      providers: [
        OpenTelegramOwnerLinkCommandHandler,
        TelegramAccountMapper,
        { provide: TELEGRAM_ACCOUNT_REPOSITORY, useValue: accountsOf(account) },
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
          context.switchToHttp().getRequest()[ACCESS_SCOPE_KEY] = emptyScope('ana', 'org-1');
          return next.handle();
        },
      })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await app.listen(0, '127.0.0.1');
    const url = await app.getUrl();
    open = (id) => fetch(`${url}/api/v1/telegram/accounts/${id}/owner-link`, { method: 'POST' });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await app?.close();
  });

  it('answers the link and when it stops working, ten minutes on', async () => {
    account.report({ state: 'connected', botId: '7000', username: 'shop_bot' });

    const response = await open(account.id);

    expect(response.status).toBe(201);
    expect(await response.text()).toMatch(
      /^\{"url":"https:\/\/t\.me\/shop_bot\?start=[\w-]+","expiresAt":"2026-12-01T12:10:00\.000Z"\}$/,
    );
  });

  it('answers 409 until the host has checked the bot', async () => {
    const response = await open(account.id);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'TELEGRAM_007' });
  });

  it('answers 404 for a Telegram bot that is not the caller’s', async () => {
    const response = await open(MISSING);

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'TELEGRAM_001' });
  });
});
