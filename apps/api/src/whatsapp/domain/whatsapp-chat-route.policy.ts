import {
  WHATSAPP_CHAT_GRANTS_MAX,
  type WhatsappChatHealth,
  type WhatsappChatRoute,
} from '@oppenheimer/shared';
import { WhatsappChatGrantEntity } from './whatsapp-chat-grant.entity';
import type { WhatsappKnownChat } from './whatsapp-message.types';
import { canonicalWhatsappNumber, sameWhatsappNumber } from './whatsapp-number.policy';

/** One chat of a number as Settings lists it: what the number saw of it, and who answers it. */
export interface WhatsappChatRouteRow {
  chatId: string;
  chatKind: 'direct' | 'group';
  chatName: string | null;
  messageCount: number;
  /** When the number last saw a message in it; null for a chat allowed before any message. */
  lastAt: Date | null;
  /** The chat's grant: allowed, with its bot (null: the number's default); null when not answered. */
  grant: WhatsappChatGrantEntity | null;
  /** How an allowed chat stands; `ok` for one the number does not allow. */
  health: WhatsappChatHealth;
  /**
   * The owner's own chat with the number: listed first among People, always
   * answered by the number's default bot, never routed.
   */
  isOwner: boolean;
}

/** What the number knows of its owner, to keep the owner's own chat and its own out. */
export interface WhatsappRouteAccount {
  organizationId: string;
  id: string;
  phone: string | null;
  isOwner(chatId: string): boolean;
}

/** One page of a number's chats, and the counts each narrowing of the list would leave. */
export interface WhatsappChatRoutePage {
  rows: WhatsappChatRouteRow[];
  /** The chats the page is one of: of its tab, answered by its `by`, holding its words. */
  total: number;
  /** The page answered: the last one when the one asked for is past the end. */
  page: number;
  limit: number;
  facets: WhatsappChatFacets;
}

/**
 * What picking each narrowing would leave: each tab with the words applied,
 * each "who answers" with the words and the tab applied, and the whole list
 * with nothing applied (`count`, `answeredCount`).
 */
export interface WhatsappChatFacets {
  tabCounts: { group: number; person: number };
  byCounts: {
    all: number;
    answered: number;
    none: number;
    default: number;
    /** Per bot that answers at least one of them by name; any other bot answers none. */
    bots: { botId: string; count: number }[];
  };
  count: number;
  answeredCount: number;
}

/**
 * How a chat stands: `stopped` while its person's stop holds, else
 * `unanswered` when it is in `unanswered`; `ok` for one the number does not
 * allow.
 */
export function whatsappChatHealth(
  grant: WhatsappChatGrantEntity | null,
  unanswered: ReadonlySet<string>,
): WhatsappChatHealth {
  if (!grant) return 'ok';
  if (grant.isStopped) return 'stopped';
  return unanswered.has(grant.chatId) ? 'unanswered' : 'ok';
}

/**
 * The words a search of a number's chats holds, each to be found in a chat
 * (its name, a person's number or its id), case aside: split on white space,
 * each once.
 */
export function whatsappChatSearchWords(query: string | undefined): string[] {
  return [...new Set((query ?? '').trim().split(/\s+/u).filter(Boolean))];
}

/**
 * The forms of a number that are not chats to route, as
 * `canonicalWhatsappNumber` writes them: the owner's own and the number's.
 */
export function unroutableWhatsappNumbers(account: {
  ownerPhone: string | null;
  phone: string | null;
}): string[] {
  return [account.ownerPhone, account.phone]
    .filter((phone): phone is string => phone !== null)
    .map(canonicalWhatsappNumber);
}

/**
 * What of a device's report a number keeps: each chat once, never the
 * owner's own chat or the number's chat with itself (they are not chats to
 * route), with no name as null.
 */
export function whatsappKnownChats(
  account: WhatsappRouteAccount,
  reported: readonly { chatId: string; chatKind: 'direct' | 'group'; chatName?: string }[],
): WhatsappKnownChat[] {
  const byId = new Map<string, WhatsappKnownChat>();
  for (const chat of reported) {
    if (!routable(account, chat.chatId, chat.chatKind)) continue;
    byId.set(chat.chatId, {
      chatId: chat.chatId,
      chatKind: chat.chatKind,
      chatName: chat.chatName ?? null,
    });
  }
  return [...byId.values()];
}

/**
 * Which of a report's chats a number writes, holding at most `max`: every
 * chat it already knows (renamed in place), then new ones while there is
 * room, in the order reported; the rest wait for their first message.
 */
export function whatsappKnownChatsUnderCap<T extends { chatId: string }>(
  known: ReadonlySet<string>,
  reported: readonly T[],
  max: number,
): T[] {
  const room = Math.max(0, max - known.size);
  const fresh = reported.filter((chat) => !known.has(chat.chatId)).slice(0, room);
  return [...reported.filter((chat) => known.has(chat.chatId)), ...fresh];
}

/** What one change of who answers a set of chats writes. */
export interface WhatsappRouteChanges {
  insert: WhatsappChatGrantEntity[];
  save: WhatsappChatGrantEntity[];
  delete: WhatsappChatGrantEntity[];
}

/** Why a change of who answers was refused, for the handler to say. */
export type WhatsappRouteRefusal =
  | { kind: 'unknown'; chatId: string }
  | { kind: 'not_routable'; chatId: string }
  | { kind: 'limit' };

/**
 * Who answers `chatIds` from now on, as grants to write: `none` removes each
 * chat's grant (its messages are only kept); `default` and `bot` allow each
 * chat not allowed yet and set every one's bot (null: the number's default).
 * Only chats Settings lists may be named (`rows`: those of `chatIds` it
 * lists); the number, which allows `allowed` chats now, never allows more
 * than `WHATSAPP_CHAT_GRANTS_MAX`. A chat already as asked writes nothing.
 */
export function whatsappRouteChanges(
  account: WhatsappRouteAccount,
  rows: readonly WhatsappChatRouteRow[],
  chatIds: readonly string[],
  route: WhatsappChatRoute,
  botId: string | null,
  allowed: number,
): WhatsappRouteChanges | WhatsappRouteRefusal {
  const rowOf = new Map(rows.map((row) => [row.chatId, row]));
  const changes: WhatsappRouteChanges = { insert: [], save: [], delete: [] };
  for (const chatId of new Set(chatIds)) {
    const row = rowOf.get(chatId);
    if (!row || row.isOwner) {
      return routable(account, chatId, 'direct')
        ? { kind: 'unknown', chatId }
        : { kind: 'not_routable', chatId };
    }
    const grant = row.grant;
    if (route === 'none') {
      if (grant) changes.delete.push(grant);
      continue;
    }
    const answeredBy = route === 'bot' ? botId : null;
    if (grant) {
      if (grant.botId === answeredBy) continue;
      grant.answerAs(answeredBy);
      changes.save.push(grant);
      continue;
    }
    changes.insert.push(
      WhatsappChatGrantEntity.allow({
        organizationId: account.organizationId,
        accountId: account.id,
        chatId: row.chatId,
        chatKind: row.chatKind,
        chatName: row.chatName,
        botId: answeredBy,
        grantedByBotId: null,
      }),
    );
  }
  if (allowed - changes.delete.length + changes.insert.length > WHATSAPP_CHAT_GRANTS_MAX) {
    return { kind: 'limit' };
  }
  return changes;
}

function routable(account: WhatsappRouteAccount, chatId: string, kind: 'direct' | 'group') {
  if (kind === 'group') return true;
  if (account.isOwner(chatId)) return false;
  return account.phone === null || !sameWhatsappNumber(account.phone, chatId);
}
