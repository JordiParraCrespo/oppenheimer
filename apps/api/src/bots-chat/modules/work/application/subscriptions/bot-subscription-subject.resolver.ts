import { Inject, Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import type { SessionId, UserId } from '@oppenheimer/shared';
import type { BotEntity } from '../../../../../bots/domain/bot.entity';
import { SessionErrors } from '../../../../../sessions/domain/sessions.errors';
import type { WorkSessionEntity } from '../../../../../sessions/domain/work-session.entity';
import { FindSessionQuery } from '../../../../../sessions/queries/find-session/find-session.query';
import type { BotFinderPort } from '../../../../application/turns/bot-finder.port';
import type { BotOwnerScopePort } from '../../../../application/turns/bot-owner-scope.port';
import { BOT_FINDER, BOT_OWNER_SCOPE } from '../../../../bots-chat.di-tokens';
import type { BotSubscriptionEntity } from '../../domain/subscriptions/bot-subscription.entity';

/** What a wake acts on: the bot, the owner it acts as, and the session as that owner reads it now. */
export interface WakeSubjectRead {
  bot: BotEntity;
  ownerUserId: UserId;
  session: WorkSessionEntity;
}

/**
 * Everything a subscription's wake reads before deciding, as one answer: the
 * subject, or null when the bot is gone, it has no owner, the owner left the
 * workspace, or the owner can no longer read the session. Null is the one way a
 * wake learns that access was lost.
 */
@Injectable()
export class BotSubscriptionSubjectResolver {
  constructor(
    @Inject(BOT_FINDER) private readonly bots: BotFinderPort,
    @Inject(BOT_OWNER_SCOPE) private readonly owners: BotOwnerScopePort,
    private readonly queries: QueryBus,
  ) {}

  async resolve(subscription: BotSubscriptionEntity): Promise<WakeSubjectRead | null> {
    const sessionId = subscription.sessionId;
    if (!sessionId) return null;
    const acting = await this.resolveOwner(subscription);
    if (!acting) return null;
    const session = await this.readable(acting.owner, sessionId);
    return session ? { bot: acting.bot, ownerUserId: acting.ownerUserId, session } : null;
  }

  /**
   * The bot and the owner it acts as, or null when the bot is gone, has no
   * owner, or the owner left the workspace: all a pull request's wake reads,
   * since the pull request itself is GitHub's, not ours to re-read.
   */
  async resolveOwner(
    subscription: BotSubscriptionEntity,
  ): Promise<{ bot: BotEntity; ownerUserId: UserId; owner: AccessScope } | null> {
    const bot = await this.bots.findBot(subscription.organizationId, subscription.botId);
    const ownerUserId = bot?.createdByUserId;
    if (!bot || !ownerUserId) return null;
    const owner = await this.owners.resolve(subscription.organizationId, ownerUserId);
    return owner ? { bot, ownerUserId, owner } : null;
  }

  /**
   * The session as `owner` reads it. The sessions module answers a session
   * someone may not read the way it answers one that does not exist,
   * `SESSIONS_001`, so that refusal is the null; anything else is a fault and
   * throws, for the outbox to retry.
   */
  private readable(owner: AccessScope, sessionId: SessionId): Promise<WorkSessionEntity | null> {
    return this.queries
      .execute<FindSessionQuery, WorkSessionEntity>(
        new FindSessionQuery({ scope: owner, sessionId }),
      )
      .catch((error: unknown) => {
        if (error instanceof AppError && error.code === SessionErrors.NOT_FOUND.code) return null;
        throw error;
      });
  }
}
