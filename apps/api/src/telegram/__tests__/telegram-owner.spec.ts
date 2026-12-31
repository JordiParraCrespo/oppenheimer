import { Duration, Time } from '@oppenheimer/backend-core';
import type { BotId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import {
  TELEGRAM_OWNER_LINK_TTL_MS,
  TelegramAccountEntity,
} from '../domain/telegram-account.entity';
import {
  TELEGRAM_HELP_LINE,
  TELEGRAM_NO_BOT_LINE,
  telegramInboundAction,
} from '../domain/telegram-inbound.policy';
import { splitTelegramText } from '../domain/telegram-text.policy';

const NOW = new Date('2026-12-01T12:00:00.000Z');

/**
 * Who a Telegram bot answers: only the owner the one-time `start` link
 * recorded, in their own direct chat; nobody else's message reaches a bot.
 */

const OWNER = '111';
const BOT = testId<BotId>('bot-1');

function connected(): TelegramAccountEntity {
  const account = TelegramAccountEntity.link({
    organizationId: testId('org'),
    userId: testId('user'),
    hostId: testId('host'),
    label: 'Shop',
  });
  account.report({ state: 'connected', botId: '7000', username: 'shop_bot' }, NOW);
  return account;
}

const RECEIVED = new Date('2026-11-28T10:00:00Z');

const direct = (senderId: string, text: string) => ({
  chatKind: 'direct' as const,
  fromBot: false,
  senderId,
  text,
  media: null,
  sentAt: new Date('2026-11-28T09:59:30Z'),
});

describe('the owner link', () => {
  // What breaks this: a guessed, reused or stale code recording an owner.
  it('records whoever sends the open code, once, before it expires', () => {
    const now = new Date('2026-11-09T10:00:00Z');
    const account = connected();
    const { code, expiresAt } = account.openOwnerLink(now);

    expect(Time.fromDate(expiresAt).since(Time.fromDate(now)).toMilliseconds()).toBe(
      TELEGRAM_OWNER_LINK_TTL_MS,
    );
    expect(account.ownerLinkCodeHash).not.toContain(code);
    expect(account.claimOwner('not-the-code', OWNER, now)).toBe(false);
    expect(account.claimOwner(code, OWNER, now)).toBe(true);
    expect(account.isOwner(OWNER)).toBe(true);
    expect(account.claimOwner(code, '999', now)).toBe(false);
    expect(account.isOwner('999')).toBe(false);
  });

  it('records nobody once the link has expired', () => {
    const now = new Date('2026-11-09T10:00:00Z');
    const account = connected();
    const { code } = account.openOwnerLink(now);
    const late = Time.fromDate(now).add(Duration.milliseconds(TELEGRAM_OWNER_LINK_TTL_MS)).toDate();
    expect(account.claimOwner(code, OWNER, late)).toBe(false);
    expect(account.ownerTelegramId).toBeNull();
  });

  // What breaks this: a new token for another Telegram bot keeping the old owner.
  it('forgets the owner when the account now holds a different Telegram bot', () => {
    const account = connected();
    const { code } = account.openOwnerLink(NOW);
    account.claimOwner(code, OWNER, NOW);
    account.report({ state: 'connected', botId: '7000' }, NOW);
    expect(account.isOwner(OWNER)).toBe(true);
    account.report({ state: 'connected', botId: '8000' }, NOW);
    expect(account.ownerTelegramId).toBeNull();
  });
});

describe('telegramInboundAction', () => {
  const owned = { ownerTelegramId: OWNER, answeringBotId: BOT };

  it('wakes the bot only for the owner in their own direct chat', () => {
    expect(telegramInboundAction(owned, direct(OWNER, ' hi there '), RECEIVED)).toEqual({
      kind: 'owner',
      command: 'message',
      text: 'hi there',
    });
    expect(telegramInboundAction(owned, direct('222', 'hi'), RECEIVED)).toEqual({
      kind: 'stranger',
    });
    expect(
      telegramInboundAction(owned, { ...direct(OWNER, 'hi'), chatKind: 'group' }, RECEIVED),
    ).toEqual({
      kind: 'ignore',
    });
    expect(
      telegramInboundAction(owned, { ...direct(OWNER, 'hi'), fromBot: true }, RECEIVED),
    ).toEqual({
      kind: 'ignore',
    });
  });

  it('reads a start code from anyone, and commands only from the owner', () => {
    expect(telegramInboundAction(owned, direct('222', '/start abc_DEF-1'), RECEIVED)).toEqual({
      kind: 'link',
      code: 'abc_DEF-1',
    });
    expect(telegramInboundAction(owned, direct('222', '/new'), RECEIVED)).toEqual({
      kind: 'stranger',
    });
    // The owner tapping a link again is answered as the owner, never as a stranger.
    expect(telegramInboundAction(owned, direct(OWNER, '/start abc_DEF-1'), RECEIVED)).toEqual({
      kind: 'reply',
      text: TELEGRAM_HELP_LINE,
    });
    expect(telegramInboundAction(owned, direct(OWNER, '/new@shop_bot'), RECEIVED)).toMatchObject({
      kind: 'owner',
      command: 'new',
    });
    expect(telegramInboundAction(owned, direct(OWNER, '/stop'), RECEIVED)).toMatchObject({
      command: 'stop',
    });
    expect(telegramInboundAction(owned, direct(OWNER, '/help'), RECEIVED)).toEqual({
      kind: 'reply',
      text: TELEGRAM_HELP_LINE,
    });
  });

  it('tells the owner when no bot answers here, and wakes nothing', () => {
    expect(
      telegramInboundAction(
        { ownerTelegramId: OWNER, answeringBotId: null },
        direct(OWNER, 'hi'),
        RECEIVED,
      ),
    ).toEqual({ kind: 'reply', text: TELEGRAM_NO_BOT_LINE });
  });

  it('keeps an owner message that came after the host was offline as context, waking nothing', () => {
    const backlog = { ...direct(OWNER, 'deploy it'), sentAt: new Date('2026-11-28T08:00:00Z') };
    expect(telegramInboundAction(owned, backlog, RECEIVED)).toEqual({ kind: 'late' });
    // A stranger's late message is still a stranger's: lateness never makes anyone the owner.
    expect(telegramInboundAction(owned, { ...backlog, senderId: '222' }, RECEIVED)).toEqual({
      kind: 'stranger',
    });
  });

  it('treats everyone as a stranger before an owner is recorded', () => {
    expect(
      telegramInboundAction(
        { ownerTelegramId: null, answeringBotId: BOT },
        direct(OWNER, 'hi'),
        RECEIVED,
      ),
    ).toEqual({ kind: 'stranger' });
  });
});

describe('splitTelegramText', () => {
  it('keeps a reply that fits whole, and cuts a long one at a space under the limit', () => {
    expect(splitTelegramText('  short  ')).toEqual(['short']);
    const parts = splitTelegramText(`${'word '.repeat(30)}end`, 40);
    expect(parts.every((part) => part.length <= 40)).toBe(true);
    expect(parts.join(' ')).toBe(`${'word '.repeat(30)}end`);
  });

  // A hard cut at an odd offset through a run of emoji would leave half a
  // character at each end, which Telegram shows as two broken glyphs.
  it('cuts a run with no space between characters, never through an emoji', () => {
    const run = '😀'.repeat(30);
    const parts = splitTelegramText(`a${run}`, 40);
    expect(parts.every((part) => part.length <= 40)).toBe(true);
    expect(parts.every((part) => part.isWellFormed())).toBe(true);
    expect(parts.join('')).toBe(`a${run}`);
  });
});
