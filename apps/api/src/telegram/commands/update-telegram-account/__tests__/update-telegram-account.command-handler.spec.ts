import { emptyScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { telegramAccountRepositoryFake } from '../../../__tests__/telegram-ports.spec-support';
import { TelegramAccountEntity } from '../../../domain/telegram-account.entity';
import { UpdateTelegramAccountCommand } from '../update-telegram-account.command';
import { UpdateTelegramAccountCommandHandler } from '../update-telegram-account.command-handler';

const NOW = new Date('2026-12-01T12:00:00.000Z');

/** What breaks it: a bot chosen that never answers, or the choice keeping the account's old date. */
describe('UpdateTelegramAccountCommandHandler', () => {
  it('hands the account to another bot, dated now', async () => {
    const account = TelegramAccountEntity.link({
      organizationId: testId('org-1'),
      userId: testId('ana'),
      hostId: testId('host-1'),
      label: 'Shop',
    });
    const accounts = telegramAccountRepositoryFake({
      findOwnById: async () => Some(account),
      saveAnswering: async () => undefined,
    });

    await new UpdateTelegramAccountCommandHandler(
      accounts,
      queryBusFake(async () => undefined),
      new FakeClock(Time.fromDate(NOW)),
    ).execute(
      new UpdateTelegramAccountCommand({
        scope: emptyScope(testId('ana'), testId('org-1')),
        accountId: account.id,
        answeringBotId: testId('bot-2'),
      }),
    );

    expect(account).toMatchObject({ answeringBotId: 'bot-2', updatedAt: NOW });
  });
});
