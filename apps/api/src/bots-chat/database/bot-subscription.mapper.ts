import { Injectable } from '@nestjs/common';
import { BOT_SESSION_WAKE_STATES, SCOPES, type Scope } from '@oppenheimer/shared';
import { BotSubscriptionEntity } from '../domain/subscriptions/bot-subscription.entity';
import {
  subscriptionKindOf,
  subscriptionUntilOf,
} from '../domain/subscriptions/bot-subscription.policy';
import { knownTaskEvents } from '../domain/subscriptions/bot-task-wake.policy';
import { BotSubscriptionOrmEntity } from './bot-subscription.orm-entity';

/** The stored scopes, keeping only those the catalog still knows. */
function scopesOf(stored: readonly string[]): Scope[] {
  return stored.filter((scope): scope is Scope => (SCOPES as readonly string[]).includes(scope));
}

/**
 * A bot's subscription between its row and the aggregate; no route reads it
 * yet. How the watch tools word one is `bot-watch-text.policy.ts`.
 */
@Injectable()
export class BotSubscriptionMapper {
  toPersistence(entity: BotSubscriptionEntity): BotSubscriptionOrmEntity {
    const record = new BotSubscriptionOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.resourceKind = entity.resourceKind;
    record.resourceId = entity.resourceId;
    record.githubRepoId = entity.pullRequest?.githubRepoId ?? null;
    record.pullNumber = entity.pullRequest?.number ?? null;
    record.repositoryFullName = entity.pullRequest?.repository ?? null;
    record.originTurnId = entity.originTurnId;
    record.purpose = entity.purpose;
    record.until = entity.until;
    record.watchedTurn = entity.watchedTurn;
    record.credentialScopes = entity.credentialScopes ? [...entity.credentialScopes] : null;
    record.timeZone = entity.timeZone;
    record.lastTurn = entity.lastTurn;
    record.lastState = entity.lastState;
    record.wakes = entity.wakes;
    record.terminalWatchId = entity.terminalWatch?.id ?? null;
    record.pattern = entity.terminalWatch?.pattern ?? null;
    record.matches = entity.matches;
    record.taskEvents = entity.taskEvents ? [...entity.taskEvents] : null;
    record.version = entity.versionAtLoad;
    return record;
  }

  toDomain(record: BotSubscriptionOrmEntity): BotSubscriptionEntity {
    const lastState = BOT_SESSION_WAKE_STATES.find((known) => known === record.lastState) ?? null;
    return BotSubscriptionEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        // CHK_bot_subscription_subject holds the columns to the kind.
        resourceKind: subscriptionKindOf(record.resourceKind),
        resourceId: record.resourceId,
        pullRequest:
          record.resourceKind === 'pull_request' &&
          record.githubRepoId !== null &&
          record.pullNumber !== null
            ? {
                githubRepoId: String(record.githubRepoId),
                number: record.pullNumber,
                repository: record.repositoryFullName ?? '',
              }
            : null,
        originTurnId: record.originTurnId,
        purpose: record.purpose,
        until: subscriptionUntilOf(record.until),
        watchedTurn: record.watchedTurn,
        credentialScopes: record.credentialScopes ? scopesOf(record.credentialScopes) : null,
        timeZone: record.timeZone,
        lastTurn: lastState ? record.lastTurn : null,
        lastState,
        wakes: record.wakes,
        terminalWatch:
          record.terminalWatchId && record.pattern
            ? { id: record.terminalWatchId, pattern: record.pattern }
            : null,
        matches: record.matches ?? 0,
        taskEvents: knownTaskEvents(record.taskEvents),
        version: record.version,
      },
    });
  }
}
