import type { AccessScope } from '@oppenheimer/backend-authz';
import type { HostId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { LinkTelegramHttpController } from '../commands/link-telegram/link-telegram.http.controller';
import { UpdateTelegramAccountHttpController } from '../commands/update-telegram-account/update-telegram-account.http.controller';
import { TelegramErrors } from '../domain/telegram.errors';
import { TelegramAccountResponseMapper } from '../dtos/telegram-account-response.mapper';

/**
 * Both Telegram routes that write and then read their answer back, when the
 * bot is disconnected in between: they answer `TELEGRAM_001`, which each
 * documents. What breaks this: the read-back throwing a plain `Error`, an
 * uncoded 500 the console can only call unexpected.
 */
describe('a Telegram bot disconnected between the write and its answer', () => {
  const ID = testId<HostId>('6f0f3f0a-5a0e-4a52-9d0c-0d4c8f1f2a11');
  const scope: AccessScope = {
    userId: testId('ana'),
    organizationId: testId('acme'),
    teamIds: [],
    grants: new Map(),
    bypass: false,
  };
  const command = commandBusFake(async () => ID);
  const gone = queryBusFake(async () => []);
  const accounts = new TelegramAccountResponseMapper();

  it.each([
    [
      LinkTelegramHttpController.prototype.link,
      () =>
        new LinkTelegramHttpController(command, gone, accounts).link(scope, {
          hostId: ID,
          token: '7012345678:token',
        }),
    ],
    [
      UpdateTelegramAccountHttpController.prototype.update,
      () =>
        new UpdateTelegramAccountHttpController(command, gone, accounts).update(scope, ID, {
          answeringBotId: null,
        }),
    ],
  ])('is a documented not found from %o', async (route, call) => {
    const { code } = TelegramErrors.ACCOUNT_NOT_FOUND;
    await expect(call()).rejects.toMatchObject({ code });
    const documented = Reflect.getMetadata('swagger/apiResponse', route);
    expect(documented[404].description).toContain(code);
  });
});
