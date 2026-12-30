import { WHATSAPP_CHAT_GRANTS_MAX } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { WhatsappChatGrantEntity } from '../domain/whatsapp-chat-grant.entity';
import {
  unroutableWhatsappNumbers,
  type WhatsappChatRouteRow,
  whatsappChatHealth,
  whatsappChatSearchWords,
  whatsappKnownChats,
  whatsappKnownChatsUnderCap,
  whatsappRouteChanges,
} from '../domain/whatsapp-chat-route.policy';

/**
 * Who answers which chats of a number, as Settings and a bot's page set it:
 * the list (merged and paged in the database, `whatsapp-chat-routes.integration.spec.ts`)
 * never routes the owner's own chat or the number's; a change allows, rebinds
 * or stops answering exactly the chats it names, and never past the number's
 * limit.
 */
const OWNER = '34600999888@s.whatsapp.net';
const NUMBER = '34611000000@s.whatsapp.net';
const FAMILY = '120363000000000001@g.us';
const MARTA = '34600111333@s.whatsapp.net';
const account = {
  organizationId: 'org',
  id: 'acc',
  phone: NUMBER,
  isOwner: (chatId: string) => chatId === OWNER,
};

function row(
  chatId: string,
  chatKind: 'direct' | 'group',
  chatName: string,
  grant: WhatsappChatGrantEntity | null = null,
): WhatsappChatRouteRow {
  return {
    chatId,
    chatKind,
    chatName,
    messageCount: 3,
    lastAt: new Date('2026-11-20T10:00:00Z'),
    grant,
    health: 'ok',
    isOwner: false,
  };
}

function grant(chatId: string, chatKind: 'direct' | 'group', botId: string | null) {
  return WhatsappChatGrantEntity.allow({
    organizationId: 'org',
    accountId: 'acc',
    chatId,
    chatKind,
    chatName: null,
    botId,
    grantedByBotId: null,
  });
}

describe('how an allowed chat stands', () => {
  // Breaks if Settings shows a stopped person as fine (the owner would ask
  // the bot to write to them again), or marks a chat it does not allow.
  it('marks a stopped chat stopped before unanswered, an unanswered one unanswered, and others ok', () => {
    const stopped = grant(MARTA, 'direct', null);
    stopped.stop(new Date());
    const unanswered = new Set([FAMILY, MARTA, '34600111555@s.whatsapp.net']);
    expect(whatsappChatHealth(grant(FAMILY, 'group', 'shop'), unanswered)).toBe('unanswered');
    expect(whatsappChatHealth(stopped, unanswered)).toBe('stopped');
    expect(whatsappChatHealth(grant(FAMILY, 'group', 'shop'), new Set())).toBe('ok');
    expect(whatsappChatHealth(null, unanswered)).toBe('ok');
  });
});

describe('what a search of the chats holds', () => {
  // Breaks if a search with two spaces asks for an empty word (every chat
  // holds it, so nothing narrows), or a repeated word is asked twice.
  it('splits on white space into each word once, nothing for a blank search', () => {
    expect(whatsappChatSearchWords('  Marta \t 600  Marta ')).toEqual(['Marta', '600']);
    expect(whatsappChatSearchWords('   ')).toEqual([]);
    expect(whatsappChatSearchWords(undefined)).toEqual([]);
  });
});

describe('the numbers a number’s list leaves out', () => {
  // Breaks if a Brazilian owner who typed the nine-digit form still finds
  // their own chat offered to route under its eight-digit address.
  it('is the owner’s and the number’s own, each in the form the database compares', () => {
    expect(
      unroutableWhatsappNumbers({
        ownerPhone: '5511987654321@s.whatsapp.net',
        phone: '34611000000@s.whatsapp.net',
      }),
    ).toEqual(['551187654321', '34611000000']);
    expect(unroutableWhatsappNumbers({ ownerPhone: null, phone: null })).toEqual([]);
  });
});

describe('the chats a number’s device reports', () => {
  const PAU = '34600111444@s.whatsapp.net';

  // Breaks if the owner's own chat or the number's chat with itself, which
  // are nobody's to route, come back through the device's contacts.
  it('keeps neither the owner’s chat nor the number’s own from a report, and each chat once', () => {
    expect(
      whatsappKnownChats(account, [
        { chatId: OWNER, chatKind: 'direct', chatName: 'Me' },
        { chatId: NUMBER, chatKind: 'direct' },
        { chatId: PAU, chatKind: 'direct' },
        { chatId: PAU, chatKind: 'direct', chatName: 'Pau' },
      ]),
    ).toEqual([{ chatId: PAU, chatKind: 'direct', chatName: 'Pau' }]);
  });
});

describe('whatsappKnownChatsUnderCap', () => {
  // Breaks if a full number stops renaming the chats it knows, drops a known
  // chat for a new one, or grows past its cap on a report.
  it('keeps every chat already known, then new ones while there is room', () => {
    const reported = ['new-1', 'old-1', 'new-2', 'old-2', 'new-3'].map((chatId) => ({ chatId }));
    const known = new Set(['old-1', 'old-2', 'gone']);
    expect(whatsappKnownChatsUnderCap(known, reported, 5).map((c) => c.chatId)).toEqual([
      'old-1',
      'old-2',
      'new-1',
      'new-2',
    ]);
    expect(whatsappKnownChatsUnderCap(known, reported, 3).map((c) => c.chatId)).toEqual([
      'old-1',
      'old-2',
    ]);
  });
});

describe('whatsappRouteChanges', () => {
  const rows = (): WhatsappChatRouteRow[] => [
    row(FAMILY, 'group', 'Family', grant(FAMILY, 'group', 'shop')),
    row(MARTA, 'direct', 'Marta'),
  ];

  // Breaks if a bulk "Answer with Juno" leaves a chat on its old bot, allows
  // nothing new, or rewrites a chat already as asked.
  it('allows the chats not allowed yet, rebinds the others, and leaves alone what is already so', () => {
    const changes = whatsappRouteChanges(account, rows(), [FAMILY, MARTA], 'bot', 'juno', 1);
    if ('kind' in changes) throw new Error(changes.kind);
    expect(changes.insert.map((g) => [g.chatId, g.chatKind, g.chatName, g.botId])).toEqual([
      [MARTA, 'direct', 'Marta', 'juno'],
    ]);
    expect(changes.save.map((g) => [g.chatId, g.botId])).toEqual([[FAMILY, 'juno']]);

    const same = whatsappRouteChanges(account, rows(), [FAMILY], 'bot', 'shop', 1);
    expect(same).toEqual({ insert: [], save: [], delete: [] });
  });

  // Breaks if "Not answered" leaves the chat allowed, or "Default bot" keeps
  // the old bot.
  it('stops answering a chat by removing its grant, and hands one to the default by clearing its bot', () => {
    const none = whatsappRouteChanges(account, rows(), [FAMILY, MARTA], 'none', null, 1);
    if ('kind' in none) throw new Error(none.kind);
    expect(none.delete.map((g) => g.chatId)).toEqual([FAMILY]);
    expect(none.insert).toEqual([]);

    const fallback = whatsappRouteChanges(account, rows(), [FAMILY], 'default', null, 1);
    if ('kind' in fallback) throw new Error(fallback.kind);
    expect(fallback.save.map((g) => g.botId)).toEqual([null]);
  });

  // Breaks if a forged id allows a chat the number never saw, the owner's
  // own chat becomes someone else's, or the limit is crossed in one go.
  it('refuses a chat it does not list, the owner’s own, and going past the number’s limit', () => {
    expect(
      whatsappRouteChanges(account, rows(), ['34699000000@s.whatsapp.net'], 'default', null, 1),
    ).toEqual({
      kind: 'unknown',
      chatId: '34699000000@s.whatsapp.net',
    });
    expect(whatsappRouteChanges(account, rows(), [OWNER], 'default', null, 1)).toEqual({
      kind: 'not_routable',
      chatId: OWNER,
    });
    const owners = [{ ...row(OWNER, 'direct', 'Me'), isOwner: true }];
    expect(whatsappRouteChanges(account, owners, [OWNER], 'default', null, 1)).toEqual({
      kind: 'not_routable',
      chatId: OWNER,
    });
    const full = WHATSAPP_CHAT_GRANTS_MAX;
    expect(whatsappRouteChanges(account, rows(), [MARTA], 'default', null, full)).toEqual({
      kind: 'limit',
    });
    // One under the limit leaves room for one more.
    const swap = whatsappRouteChanges(account, rows(), [MARTA], 'default', null, full - 1);
    expect('kind' in swap).toBe(false);
  });
});
