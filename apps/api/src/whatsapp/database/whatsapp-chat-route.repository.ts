import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { escapeLike } from '@oppenheimer/backend-core';
import type { BotId, WhatsappChatKind } from '@oppenheimer/shared';
import type { EntityManager, Repository } from 'typeorm';
import type { WhatsappChatFacets } from '../domain/whatsapp-chat-route.policy';
import { WhatsappChatGrantMapper } from './whatsapp-chat-grant.mapper';
import { WhatsappChatGrantOrmEntity } from './whatsapp-chat-grant.orm-entity';
import type {
  WhatsappChatFilter,
  WhatsappChatListing,
  WhatsappChatRoutePageRecord,
  WhatsappChatRouteRecord,
  WhatsappChatRouteRepositoryPort,
} from './whatsapp-chat-route.repository.port';

/**
 * `canonicalWhatsappNumber` over a stored chat id (`x`): a person's digits,
 * Brazil's old eight-digit mobiles and Mexico's `521` folded, any other
 * address as it is.
 */
const canonical = (x: string) => `CASE WHEN split_part(${x}, '@', 2) = 's.whatsapp.net'
  THEN regexp_replace(
         regexp_replace(split_part(split_part(${x}, '@', 1), ':', 1), '^55([0-9]{2})9([0-9]{8})$', '55\\1\\2'),
         '^521([0-9]{10})$', '52\\1')
  ELSE ${x} END`;

/** A person's number as the console writes it (`+34600111222`); null for a group. */
const phone = (x: string) => `CASE WHEN split_part(${x}, '@', 2) = 's.whatsapp.net'
  AND split_part(${x}, '@', 1) <> '' THEN '+' || split_part(split_part(${x}, '@', 1), ':', 1) END`;

/**
 * Every chat of a number, once, with who answers it and what a search reads
 * in it. $1 workspace, $2 number, $3 the numbers not routed, $4 the owner's
 * own chat (null: not listed), $5 whether the number has a default bot, $6
 * the chats to read (null: all). A seen chat takes the kind and the name of
 * its newest message that has one, else the device's; a reported one the
 * device's name, else its grant's.
 */
const CHATS = `
  seen AS (
    SELECT m."chatId",
           (array_agg(m."chatKind" ORDER BY m."sentAt" DESC, m.id DESC))[1] AS kind,
           (array_agg(m."chatName" ORDER BY m."sentAt" DESC, m.id DESC)
              FILTER (WHERE m."chatName" IS NOT NULL))[1] AS name,
           count(*)::int AS "messageCount",
           max(m."sentAt") AS "lastAt"
      FROM whatsapp_message m
     WHERE m."organizationId" = $1 AND m."accountId" = $2
       AND ($6::varchar[] IS NULL OR m."chatId" = ANY($6::varchar[]))
     GROUP BY m."chatId"
  ),
  known AS (
    SELECT k."chatId", k."chatKind" AS kind, k."chatName" AS name,
           row_number() OVER (ORDER BY k."chatKind" = 'group' DESC, k."chatName", k."chatId") AS rank
      FROM whatsapp_known_chat k
     WHERE k."organizationId" = $1 AND k."accountId" = $2
       AND ($6::varchar[] IS NULL OR k."chatId" = ANY($6::varchar[]))
  ),
  granted AS (
    SELECT g.* FROM whatsapp_chat_grant g
     WHERE g."organizationId" = $1 AND g."accountId" = $2
       AND ($6::varchar[] IS NULL OR g."chatId" = ANY($6::varchar[]))
  ),
  merged AS (
    SELECT i."chatId",
           CASE WHEN s."chatId" IS NOT NULL THEN 1 WHEN k."chatId" IS NOT NULL THEN 2 ELSE 3 END AS section,
           coalesce(s.kind, k.kind, g."chatKind") AS kind,
           CASE WHEN s."chatId" IS NOT NULL THEN coalesce(s.name, k.name)
                WHEN k."chatId" IS NOT NULL THEN coalesce(k.name, g."chatName")
                ELSE g."chatName" END AS name,
           coalesce(s."messageCount", 0) AS "messageCount", s."lastAt", k.rank AS "knownRank",
           false AS "isOwner",
           g.id AS "grantId", g."chatKind" AS "grantKind", g."chatName" AS "grantName", g."botId",
           g."grantedByBotId", g."stoppedAt", g."createdAt" AS "grantedAt", g."updatedAt" AS "grantUpdatedAt"
      FROM (SELECT "chatId" FROM seen UNION SELECT "chatId" FROM known UNION SELECT "chatId" FROM granted) i
      LEFT JOIN seen s ON s."chatId" = i."chatId"
      LEFT JOIN known k ON k."chatId" = i."chatId"
      LEFT JOIN granted g ON g."chatId" = i."chatId"
  ),
  listed AS (
    SELECT * FROM merged
     WHERE NOT (kind = 'direct' AND ${canonical('"chatId"')} = ANY($3::text[]))
    UNION ALL
    SELECT $4::varchar, 0, 'direct', NULL, coalesce(s."messageCount", 0), s."lastAt", NULL, true,
           NULL::uuid, NULL, NULL, NULL::uuid, NULL::uuid, NULL::timestamptz, NULL::timestamptz, NULL::timestamptz
      FROM (SELECT 1) one LEFT JOIN seen s ON s."chatId" = $4::varchar
     WHERE $4::varchar IS NOT NULL
  ),
  chats AS (
    SELECT l.*, a.answer,
           (a.answer = 'bot' OR (a.answer = 'default' AND $5::boolean)) AS answered,
           concat_ws(' ', l.name, ${phone('l."chatId"')}, l."chatId") AS words
      FROM listed l
     CROSS JOIN LATERAL (
       SELECT CASE WHEN l."isOwner" THEN 'default' WHEN l."grantId" IS NULL THEN 'none'
                   WHEN l."botId" IS NULL THEN 'default' ELSE 'bot' END AS answer
     ) a
  )`;

/**
 * The chats narrowed: `worded` holds every word ($7, escaped for `ILIKE`)
 * somewhere in what the row shows, less the chats bot $9 answers and the
 * owner's own when $9 is set; `tabbed` is of the kind asked ($8; null:
 * both). `ILIKE` folds case one character at a time, so `İ` is found by `i`
 * and an accented name by its capitals.
 */
const NARROWED = `
  worded AS (
    SELECT * FROM chats c
     WHERE NOT EXISTS (
       SELECT 1 FROM unnest($7::text[]) w(word)
        WHERE NOT (c.words ILIKE '%' || w.word || '%' ESCAPE '\\')
     )
       AND ($9::varchar IS NULL
            OR NOT (c."isOwner" OR (c.answer = 'bot' AND c."botId"::text = $9::varchar)))
  ),
  tabbed AS (SELECT * FROM worded WHERE $8::varchar IS NULL OR kind = $8::varchar)`;

/** Whether a row is answered as `$10` asks: `all`, `answered`, `none`, `default` or a bot's id. */
const BY = `($10::varchar = 'all'
  OR ($10::varchar = 'answered' AND answered)
  OR ($10::varchar IN ('none', 'default') AND answer = $10::varchar)
  OR (answer = 'bot' AND "botId"::text = $10::varchar))`;

/**
 * The list's order: the owner's own, then seen (newest first), then reported
 * (groups, then people, by name), then allowed only (oldest grant first),
 * the chat's id last, so a chat is on one page only.
 */
const ORDER = `section,
  CASE WHEN section = 1 THEN "lastAt" END DESC,
  CASE WHEN section = 2 THEN "knownRank" END,
  CASE WHEN section = 3 THEN "grantedAt" END,
  "chatId"`;

const ROW_COLUMNS = `"chatId", kind, name, "messageCount", "lastAt", "isOwner", "grantId", "grantKind",
  "grantName", "botId", "grantedByBotId", "stoppedAt", "grantedAt", "grantUpdatedAt"`;

interface ChatRow {
  chatId: string;
  kind: WhatsappChatKind;
  name: string | null;
  messageCount: number;
  lastAt: Date | null;
  isOwner: boolean;
  grantId: string | null;
  grantKind: WhatsappChatKind | null;
  grantName: string | null;
  botId: BotId | null;
  grantedByBotId: BotId | null;
  stoppedAt: Date | null;
  grantedAt: Date | null;
  grantUpdatedAt: Date | null;
}

interface FacetRow {
  count: number;
  answeredCount: number;
  group: number;
  person: number;
  all: number;
  answered: number;
  none: number;
  default: number;
  bots: { botId: BotId; count: number }[];
}

@Injectable()
export class WhatsappChatRouteRepository implements WhatsappChatRouteRepositoryPort {
  constructor(
    @InjectRepository(WhatsappChatGrantOrmEntity)
    private readonly repository: Repository<WhatsappChatGrantOrmEntity>,
    private readonly grants: WhatsappChatGrantMapper,
  ) {}

  async findPage(
    listing: WhatsappChatListing,
    filter: WhatsappChatFilter,
  ): Promise<WhatsappChatRoutePageRecord> {
    const base = [
      ...this.params(listing, null),
      filter.words.map(escapeLike),
      filter.kind,
      filter.except,
    ];
    // The counts and the page from one snapshot, so the page agrees with its total.
    return this.repository.manager.transaction('REPEATABLE READ', async (manager) => {
      const facets = await this.facets(manager, base);
      const total = totalOf(facets, filter.by);
      const pages = Math.max(1, Math.ceil(total / filter.limit));
      const page = Math.min(Math.max(1, filter.page), pages);
      const rows: ChatRow[] = await manager.query(
        `WITH ${CHATS}, ${NARROWED}
         SELECT ${ROW_COLUMNS} FROM tabbed WHERE ${BY}
          ORDER BY ${ORDER}
          LIMIT $11 OFFSET $12`,
        [...base, filter.by, filter.limit, (page - 1) * filter.limit],
      );
      return { rows: rows.map((row) => this.toRecord(listing, row)), total, page, facets };
    });
  }

  async findByIds(
    listing: WhatsappChatListing,
    chatIds: readonly string[],
  ): Promise<WhatsappChatRouteRecord[]> {
    if (chatIds.length === 0) return [];
    const rows: ChatRow[] = await this.repository.query(
      `WITH ${CHATS} SELECT ${ROW_COLUMNS} FROM chats ORDER BY ${ORDER}`,
      this.params({ ...listing, ownerChatId: null }, [...new Set(chatIds)]),
    );
    return rows.map((row) => this.toRecord(listing, row));
  }

  private params(listing: WhatsappChatListing, chatIds: string[] | null): unknown[] {
    return [
      listing.organizationId,
      listing.accountId,
      [...listing.unroutable],
      listing.ownerChatId,
      listing.hasDefault,
      chatIds,
    ];
  }

  private async facets(manager: EntityManager, params: unknown[]): Promise<WhatsappChatFacets> {
    const [row]: FacetRow[] = await manager.query(
      `WITH ${CHATS}, ${NARROWED}
       SELECT (SELECT count(*) FROM chats)::int AS count,
              (SELECT count(*) FILTER (WHERE answered) FROM chats)::int AS "answeredCount",
              (SELECT count(*) FILTER (WHERE kind = 'group') FROM worded)::int AS "group",
              (SELECT count(*) FILTER (WHERE kind = 'direct') FROM worded)::int AS person,
              (SELECT count(*) FROM tabbed)::int AS "all",
              (SELECT count(*) FILTER (WHERE answered) FROM tabbed)::int AS answered,
              (SELECT count(*) FILTER (WHERE answer = 'none') FROM tabbed)::int AS "none",
              (SELECT count(*) FILTER (WHERE answer = 'default') FROM tabbed)::int AS "default",
              (SELECT coalesce(json_agg(json_build_object('botId', b."botId", 'count', b.n)
                                        ORDER BY b."botId"), '[]'::json)
                 FROM (SELECT "botId", count(*)::int AS n FROM tabbed
                        WHERE answer = 'bot' GROUP BY "botId") b) AS bots`,
      params,
    );
    // allow(plain-error): a SELECT of aggregates with no FROM always answers one row
    if (!row) throw new Error('The chats facets query answered no row');
    return {
      tabCounts: { group: row.group, person: row.person },
      byCounts: {
        all: row.all,
        answered: row.answered,
        none: row.none,
        default: row.default,
        bots: row.bots,
      },
      count: row.count,
      answeredCount: row.answeredCount,
    };
  }

  private toRecord(listing: WhatsappChatListing, row: ChatRow): WhatsappChatRouteRecord {
    return {
      chatId: row.chatId,
      chatKind: row.kind,
      chatName: row.name,
      messageCount: Number(row.messageCount),
      lastAt: row.lastAt,
      isOwner: row.isOwner,
      grant: row.grantId ? this.grants.toDomain(this.grantRecord(listing, row)) : null,
    };
  }

  private grantRecord(listing: WhatsappChatListing, row: ChatRow): WhatsappChatGrantOrmEntity {
    const record = new WhatsappChatGrantOrmEntity();
    record.id = row.grantId as string;
    record.organizationId = listing.organizationId;
    record.accountId = listing.accountId;
    record.chatId = row.chatId;
    record.chatKind = row.grantKind ?? row.kind;
    record.chatName = row.grantName;
    record.botId = row.botId;
    record.grantedByBotId = row.grantedByBotId;
    record.stoppedAt = row.stoppedAt;
    record.createdAt = row.grantedAt as Date;
    record.updatedAt = row.grantUpdatedAt as Date;
    return record;
  }
}

/** How many chats of the tab `by` leaves, read off the counts. */
function totalOf(facets: WhatsappChatFacets, by: string): number {
  const counts = facets.byCounts;
  if (by === 'all' || by === 'answered' || by === 'none' || by === 'default') return counts[by];
  return counts.bots.find((bot) => bot.botId === by)?.count ?? 0;
}
