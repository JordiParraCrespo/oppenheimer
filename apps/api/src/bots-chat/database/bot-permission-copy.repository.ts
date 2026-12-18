import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { BotCopy, BotCopyRepositoryPort } from '../../bots/database/bot-copy.repository.port';

/**
 * A duplicate's tool decisions and approval rules, as its source holds them now,
 * written on the duplicate's own insert (`BotsModule.contributeCopy`). A grant for
 * one subject ("always allow for this repository") is what the source was told
 * once and stays with it, so the copy never asks less than its source.
 */
@Injectable()
export class BotPermissionCopyRepository implements BotCopyRepositoryPort {
  async copyWithin(
    manager: EntityManager,
    { organizationId, sourceId, botId }: BotCopy,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO bot_tool_permission ("organizationId", "botId", tool, decision, "createdByUserId")
       SELECT "organizationId", $3, tool, decision, "createdByUserId" FROM bot_tool_permission
        WHERE "organizationId" = $1 AND "botId" = $2 AND "subjectKind" IS NULL`,
      [organizationId, sourceId, botId],
    );
    await manager.query(
      `INSERT INTO bot_permission_rule ("organizationId", "botId", effect, text, "createdByUserId", "createdAt")
       SELECT "organizationId", $3, effect, text, "createdByUserId", "createdAt" FROM bot_permission_rule
        WHERE "organizationId" = $1 AND "botId" = $2`,
      [organizationId, sourceId, botId],
    );
  }
}
