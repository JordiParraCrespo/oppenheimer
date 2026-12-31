import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  BotChatStateRepositoryPort,
  BotRef,
  BotWords,
} from './bot-chat-state.repository.port';

/** How much of a message the sidebar's line keeps. */
const PREVIEW_MAX = 200;

/** The sidebar's line of a message's words (`content`, an SQL expression): one line, cut. */
const previewOf = (content: string) =>
  `left(btrim(regexp_replace(${content}, '\\s+', ' ', 'g')), ${PREVIEW_MAX})`;

/** The bot's last curation is `$3` milliseconds old, or it never had one. */
const CURATION_DUE = `("skillsCuratedAt" IS NULL
  OR "skillsCuratedAt" <= now() - make_interval(secs => $3::double precision / 1000))`;

/** Every statement finds its one row by UQ_bot_organization_id. */
@Injectable()
export class BotChatStateRepository implements BotChatStateRepositoryPort {
  async recordWordsWithin(
    manager: EntityManager,
    { organizationId, botId }: BotRef,
    { role, content }: BotWords,
  ): Promise<void> {
    // A reply also moves `lastReplyAt`, the sidebar's blue dot; your own words never do.
    await manager.query(
      `UPDATE bot SET "lastMessageAt" = now(), "lastMessagePreview" = ${previewOf('$3::text')},
         "lastReplyAt" = CASE WHEN $4 = 'assistant' THEN now() ELSE "lastReplyAt" END
        WHERE "organizationId" = $1 AND id = $2`,
      [organizationId, botId, content, role],
    );
  }

  async refreshWordsWithin(
    manager: EntityManager,
    { organizationId, botId }: BotRef,
  ): Promise<void> {
    await manager.query(
      `UPDATE bot SET ("lastMessageAt", "lastMessagePreview") = (
         SELECT message."createdAt", ${previewOf('message.content')}
           FROM bot_message message
          WHERE message."organizationId" = $1 AND message."botId" = $2
            AND message.role IN ('user', 'assistant') AND message.content <> ''
          ORDER BY message."createdAt" DESC, message.position DESC
          LIMIT 1),
        "lastReplyAt" = (
         SELECT max(message."createdAt") FROM bot_message message
          WHERE message."organizationId" = $1 AND message."botId" = $2
            AND message.role = 'assistant' AND message.content <> '')
        WHERE "organizationId" = $1 AND id = $2`,
      [organizationId, botId],
    );
  }

  async clearWordsWithin(manager: EntityManager, { organizationId, botId }: BotRef): Promise<void> {
    await manager.query(
      `UPDATE bot SET "lastMessageAt" = NULL, "lastMessagePreview" = NULL
        WHERE "organizationId" = $1 AND id = $2`,
      [organizationId, botId],
    );
  }

  async isCurationDue(
    manager: EntityManager,
    { organizationId, botId }: BotRef,
    intervalMs: number,
  ): Promise<boolean> {
    const due: unknown[] = await manager.query(
      `SELECT 1 FROM bot WHERE "organizationId" = $1 AND id = $2 AND ${CURATION_DUE}`,
      [organizationId, botId, intervalMs],
    );
    return due.length > 0;
  }

  async claimCurationWithin(
    manager: EntityManager,
    { organizationId, botId }: BotRef,
    intervalMs: number,
  ): Promise<boolean> {
    const [, claimed]: [unknown[], number] = await manager.query(
      `UPDATE bot SET "skillsCuratedAt" = now()
        WHERE "organizationId" = $1 AND id = $2 AND ${CURATION_DUE}`,
      [organizationId, botId, intervalMs],
    );
    return claimed === 1;
  }
}
