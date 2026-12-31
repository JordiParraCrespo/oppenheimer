import { testId } from '../../__tests__/ids.spec-support';
import { TelegramAccountEntity } from '../domain/telegram-account.entity';

/**
 * A Telegram account's changes are dated by the instant they are handed. What
 * breaks it: a change that keeps the account's old date.
 */
const NOW = new Date('2026-12-01T12:00:00.000Z');

const linked = () =>
  TelegramAccountEntity.link({
    organizationId: testId('org-1'),
    userId: testId('ana'),
    hostId: testId('host-1'),
    label: 'Shop',
  });

describe('the date of a Telegram account’s change', () => {
  it.each<[string, (account: TelegramAccountEntity) => void]>([
    ['a connect with a new token', (account) => account.reconnect(undefined, NOW)],
    ['a token refused', (account) => account.refuseToken({ code: 'TG_001' }, 'connected', NOW)],
    ['the host’s report', (account) => account.report({ state: 'connected' }, NOW)],
  ])('is when %s reached it', (_, change) => {
    const account = linked();
    change(account);
    expect(account.updatedAt).toEqual(NOW);
  });
});
