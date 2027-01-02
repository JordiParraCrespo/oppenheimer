import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { TelegramAccountEntity } from '../domain/telegram-account.entity';
import type { TelegramChat, TelegramMessage } from '../domain/telegram-message.types';
import { pickTelegramChat } from '../domain/telegram-send.policy';

const NOW = new Date('2026-12-01T12:00:00.000Z');

const account = () =>
  TelegramAccountEntity.link({
    organizationId: testId('org'),
    userId: testId('user'),
    hostId: testId('host'),
    label: '  ',
  });

function chat(
  chatId: string,
  chatName: string | null,
  last: Partial<TelegramMessage> = {},
): TelegramChat {
  return {
    accountId: 'a',
    chatId,
    chatKind: chatId.startsWith('-') ? 'group' : 'direct',
    chatName,
    handle: chatId.startsWith('-') ? null : (last.senderUsername ?? null),
    messageCount: 1,
    last: { fromBot: false, senderUsername: null, ...last } as TelegramMessage,
  };
}

describe('TelegramAccountEntity', () => {
  it('starts connecting, named Telegram when the person gave no name', () => {
    expect(account()).toMatchObject({ status: 'connecting', label: 'Telegram' });
  });

  it('keeps the bot’s id, username and name once learned', () => {
    const linked = account();
    linked.report(
      {
        state: 'connected',
        botId: '7012345678',
        username: 'shop_helper_bot',
        name: 'Shop helper',
      },
      NOW,
    );
    linked.report({ state: 'connecting' }, NOW);
    expect(linked).toMatchObject({
      status: 'connecting',
      botId: '7012345678',
      username: 'shop_helper_bot',
      displayName: 'Shop helper',
    });
  });

  it('connects again from a revoked token, clearing the reason', () => {
    const linked = account();
    linked.report({ state: 'revoked', reason: 'Telegram refused that token' }, NOW);
    linked.reconnect('Shop', NOW);
    expect(linked).toMatchObject({ status: 'connecting', statusReason: null, label: 'Shop' });
  });
});

describe('pickTelegramChat', () => {
  const chats = [
    chat('123456789', 'Marta Vidal', { senderUsername: 'martav' }),
    chat('223456789', 'Marta Ruiz', { senderUsername: 'mruiz' }),
    chat('-1001234567890', 'Shop team'),
  ];

  it('takes an id exactly, an @username, and a name whole before a part of one', () => {
    expect(pickTelegramChat(chats, '-1001234567890')).toBe(chats[2]);
    expect(pickTelegramChat(chats, '@MartaV')).toBe(chats[0]);
    expect(pickTelegramChat(chats, 'marta ruiz')).toBe(chats[1]);
    expect(pickTelegramChat(chats, 'shop')).toBe(chats[2]);
  });

  it('answers ambiguous for a part two names share, and nothing for none', () => {
    expect(pickTelegramChat(chats, 'marta')).toBe('ambiguous');
    expect(pickTelegramChat(chats, 'Pedro')).toBeNull();
  });
});
