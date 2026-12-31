import {
  type HostId,
  type OrganizationId,
  type UserId,
  WHATSAPP_SENDS_PER_DAY,
} from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { whatsappAnswerResolverFake } from './whatsapp-collaborators.spec-support';
import {
  whatsappAccountRepositoryFake,
  whatsappChatGrantRepositoryFake,
  whatsappDeviceFake,
  whatsappMessageRepositoryFake,
} from './whatsapp-ports.spec-support';
import 'reflect-metadata';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WhatsappAnswerResolver } from '../application/whatsapp-answer.resolver';
import { WhatsappSendGuardResolver } from '../application/whatsapp-send-guard.resolver';
import { ReceiveWhatsappMessagesCommand } from '../commands/receive-whatsapp-messages/receive-whatsapp-messages.command';
import { ReceiveWhatsappMessagesCommandHandler } from '../commands/receive-whatsapp-messages/receive-whatsapp-messages.command-handler';
import { RecordWhatsappChatsCommand } from '../commands/record-whatsapp-chats/record-whatsapp-chats.command';
import { RecordWhatsappChatsCommandHandler } from '../commands/record-whatsapp-chats/record-whatsapp-chats.command-handler';
import { SendWhatsappMessageCommand } from '../commands/send-whatsapp-message/send-whatsapp-message.command';
import { SendWhatsappMessageCommandHandler } from '../commands/send-whatsapp-message/send-whatsapp-message.command-handler';
import type { WhatsappAccountRepositoryPort } from '../database/whatsapp-account.repository.port';
import type { WhatsappKnownChatRepositoryPort } from '../database/whatsapp-known-chat.repository.port';
import type { WhatsappMessageRepositoryPort } from '../database/whatsapp-message.repository.port';
import { WhatsappAccountEntity } from '../domain/whatsapp-account.entity';

/**
 * The three elapsed windows the module reads off the clock: a bot's sends in
 * the last 24 hours (the send limit), messages kept for 90 days (intake's
 * prune), and a known chat forgotten after 7 days unreported. Each is a count
 * of elapsed hours back from one reading of the clock, never a calendar day,
 * so the cutoff is pinned to the millisecond with the clock frozen on the
 * hour a DST change starts and ends, in a zone that has one. The repository
 * doubles apply the operators the SQL does (`>=` for the count, `<` for the
 * prune and the stale cut), so each window's edge row is checked on both
 * sides; the SQL itself is `whatsapp.integration.spec.ts`'s.
 */

const ORG = testId<OrganizationId>('0b3e2a1c-1111-4c5d-8e6f-70819203b4c5');
const USER = testId<UserId>('0b3e2a1c-2222-4c5d-8e6f-70819203b4c5');
const HOST = testId<HostId>('0b3e2a1c-3333-4c5d-8e6f-70819203b4c5');
const CHAT = '34600333444@s.whatsapp.net';
const MS = 1;

/** Where the module's clock stands; each case sets it. */
const clock = new FakeClock(Time.fromEpochMilliseconds(0));

/** Europe/Madrid springs forward at 01:00 UTC on 2026-03-29 and falls back at 01:00 UTC on 2026-10-25. */
const SPRING_FORWARD = '2026-03-29T01:00:00.000Z';
const FALL_BACK = '2026-10-25T01:00:00.000Z';

beforeEach(() => {
  vi.stubEnv('TZ', 'Europe/Madrid');
});

function at(iso: string): Date {
  return new Date(iso);
}

function shifted(date: Date, ms: number): Date {
  return Time.fromDate(date).add(Duration.milliseconds(ms)).toDate();
}

function scope(): AccessScope {
  return { userId: USER, organizationId: ORG, teamIds: [], grants: new Map(), bypass: false };
}

function connected(): WhatsappAccountEntity {
  const account = WhatsappAccountEntity.link({
    organizationId: ORG,
    userId: USER,
    hostId: HOST,
    label: 'Spare',
  });
  account.report({ state: 'connected', phone: '34600111222@s.whatsapp.net' }, clock.now().toDate());
  return account;
}

function accountsOf(account: WhatsappAccountEntity): WhatsappAccountRepositoryPort {
  return whatsappAccountRepositoryFake({
    findOwnById: async (_scope, id) => (id === account.id ? Some(account) : None),
    findByHostForSystem: async (hostId) => (hostId === account.hostId ? Some(account) : None),
  } as Pick<WhatsappAccountRepositoryPort, 'findOwnById' | 'findByHostForSystem'>);
}

/** The number's messages in memory, counted and pruned with the SQL's operators. */
function messagesAt(sentAt: { bot: Date[]; any: Date[] }) {
  const rows = { bot: [...sentAt.bot], any: [...sentAt.any] };
  const messages = {
    claimBotSend: vi.fn(async (_ref, since: Date, cap: number) => {
      const sentInWindow = rows.bot.filter((sent) => sent >= since).length;
      return sentInWindow >= cap
        ? { outcome: 'over_cap' as const, sentInWindow }
        : { outcome: 'claimed' as const, claimId: 'claim-1' };
    }),
    pruneBefore: vi.fn(async (_ref, before: Date, limit: number) => {
      const old = rows.any.filter((sent) => sent < before).slice(0, limit);
      rows.any = rows.any.filter((sent) => !old.includes(sent));
      return old.length;
    }),
    pruneBeyond: vi.fn(async () => 0),
    insertMany: vi.fn(async () => []),
    recordBotSend: vi.fn(async () => {}),
    findUnanswered: vi.fn(async () => new Set<string>()),
  } satisfies Partial<WhatsappMessageRepositoryPort>;
  return { messages: whatsappMessageRepositoryFake(messages), spies: messages, rows };
}

function sendHandler(account: WhatsappAccountEntity, messages: WhatsappMessageRepositoryPort) {
  const device = {
    send: vi.fn(async () => ({ kind: 'sent' as const, id: '3EB1', sentAt: clock.now().toDate() })),
  };
  const grants = whatsappChatGrantRepositoryFake({
    findByChat: vi.fn(async () => None),
  });
  const handler = new SendWhatsappMessageCommandHandler(
    accountsOf(account),
    messages,
    whatsappDeviceFake(device),
    new WhatsappSendGuardResolver(messages, grants),
    clock,
  );
  return { handler, device };
}

function send(account: WhatsappAccountEntity) {
  return new SendWhatsappMessageCommand({
    scope: scope(),
    accountId: account.id,
    chat: { chatId: CHAT, chatKind: 'direct', chatName: 'Marta' },
    text: 'Tuesday works.',
    botId: testId('bot-1'),
  });
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  return undefined;
}

describe.each([
  ['spring forward', SPRING_FORWARD, '2026-03-28T01:00:00.000Z'],
  ['fall back', FALL_BACK, '2026-10-24T01:00:00.000Z'],
])('the send limit, with the clock frozen on the %s', (_label, now, dayBefore) => {
  // What breaks this: a window counted in calendar days, which is 23 or 25
  // hours long on these two dates, or read from a second clock sample.
  it('counts the bot’s sends from exactly 24 elapsed hours before now', async () => {
    clock.set(Time.fromDate(at(now)));
    const account = connected();
    const { messages, spies } = messagesAt({ bot: [], any: [] });

    await sendHandler(account, messages).handler.execute(send(account));

    expect(spies.claimBotSend).toHaveBeenCalledTimes(1);
    expect(spies.claimBotSend).toHaveBeenCalledWith(
      { organizationId: ORG, accountId: account.id },
      at(dayBefore),
      WHATSAPP_SENDS_PER_DAY,
    );
  });

  it('refuses the 101st send when the 100th went at the window’s first millisecond', async () => {
    clock.set(Time.fromDate(at(now)));
    const account = connected();
    const edge = at(dayBefore);
    const { messages } = messagesAt({
      bot: [edge, ...Array.from({ length: 99 }, () => shifted(edge, 60_000))],
      any: [],
    });
    const { handler, device } = sendHandler(account, messages);

    expect(await codeOf(handler.execute(send(account)))).toBe('WHATSAPP_009');
    expect(device.send).not.toHaveBeenCalled();
  });

  it('sends when the oldest of a hundred went one millisecond before the window', async () => {
    clock.set(Time.fromDate(at(now)));
    const account = connected();
    const edge = at(dayBefore);
    const { messages } = messagesAt({
      bot: [shifted(edge, -MS), ...Array.from({ length: 99 }, () => shifted(edge, 60_000))],
      any: [],
    });
    const { handler, device } = sendHandler(account, messages);

    await expect(handler.execute(send(account))).resolves.toBe('3EB1');
    expect(device.send).toHaveBeenCalledTimes(1);
  });
});

describe.each([
  ['spring forward', SPRING_FORWARD, '2025-12-29T01:00:00.000Z'],
  ['fall back', FALL_BACK, '2026-07-27T01:00:00.000Z'],
])('intake’s retention, with the clock frozen on the %s', (_label, now, retentionEdge) => {
  function intake(account: WhatsappAccountEntity, messages: WhatsappMessageRepositoryPort) {
    const answers = {
      decide: vi.fn(async () => ({ drafts: [], actionOf: () => ({ kind: 'ignore' as const }) })),
      owed: vi.fn(() => undefined),
      answer: vi.fn(async () => {}),
    } satisfies Pick<WhatsappAnswerResolver, 'decide' | 'owed' | 'answer'>;
    return new ReceiveWhatsappMessagesCommandHandler(
      accountsOf(account),
      messages,
      whatsappAnswerResolverFake(answers),
      clock,
    ).execute(new ReceiveWhatsappMessagesCommand({ hostId: HOST, messages: [] }));
  }

  // What breaks this: 90 calendar days, which crosses a DST change and lands
  // an hour off, or a prune that takes the message sent on the edge.
  it('prunes messages sent before exactly 90 elapsed days ago and keeps the one on the edge', async () => {
    clock.set(Time.fromDate(at(now)));
    const account = connected();
    const edge = at(retentionEdge);
    const { messages, spies, rows } = messagesAt({
      bot: [],
      any: [shifted(edge, -MS), edge, shifted(edge, MS)],
    });

    await intake(account, messages);

    expect(spies.pruneBefore).toHaveBeenCalledTimes(1);
    expect(spies.pruneBefore).toHaveBeenCalledWith(
      { organizationId: ORG, accountId: account.id },
      edge,
      500,
    );
    expect(rows.any).toEqual([edge, shifted(edge, MS)]);
  });
});

describe.each([
  ['spring forward', SPRING_FORWARD, '2026-03-22T01:00:00.000Z'],
  ['fall back', FALL_BACK, '2026-10-18T01:00:00.000Z'],
])('the known chats’ stale cut, with the clock frozen on the %s', (_label, now, staleEdge) => {
  // What breaks this: 7 calendar days across the change, an hour off, which
  // forgets a chat reported in the last week or keeps one past it.
  it('forgets chats unreported since before exactly 7 elapsed days ago, keeping the edge', async () => {
    clock.set(Time.fromDate(at(now)));
    const account = connected();
    const edge = at(staleEdge);
    let updatedAt = [shifted(edge, -MS), edge, shifted(edge, MS)];
    const known = {
      findAll: vi.fn(async () => []),
      record: vi.fn(async (_of, _chats, _max, staleBefore: Date) => {
        updatedAt = updatedAt.filter((seen) => !(seen < staleBefore));
      }),
    } satisfies WhatsappKnownChatRepositoryPort;

    await new RecordWhatsappChatsCommandHandler(accountsOf(account), known, clock).execute(
      new RecordWhatsappChatsCommand({
        hostId: HOST,
        chats: [{ chatId: CHAT, chatKind: 'direct', chatName: 'Marta' }],
      }),
    );

    expect(known.record).toHaveBeenCalledTimes(1);
    expect(known.record).toHaveBeenCalledWith(
      { organizationId: ORG, accountId: account.id },
      [{ chatId: CHAT, chatKind: 'direct', chatName: 'Marta' }],
      5_000,
      edge,
    );
    expect(updatedAt).toEqual([edge, shifted(edge, MS)]);
  });
});
