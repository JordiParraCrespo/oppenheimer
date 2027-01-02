import { Inject, Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import {
  type AutomationId,
  type BotId,
  botDefaultModel,
  type OrganizationId,
} from '@oppenheimer/shared';
import { slackSubjectRef } from '@oppenheimer/shared/automations';
import type {
  AutomationRunTargetPort,
  RunTargetContext,
  RunTargetDecision,
} from '../../automations/application/runs/automation-run-target.port';
import type { RunDispatchRef } from '../../automations/domain/automation.types';
import {
  composeRunPrompt,
  type RunEventView,
} from '../../automations/domain/runs/run-launch.policy';
import type { RunRefusal } from '../../automations/domain/runs/run-refusal.policy';
import { watchesSlackSubject } from '../../automations/domain/triggers/trigger-config.policy';
import { BotErrors } from '../../bots/domain/bots.errors';
import { SlackErrors } from '../../slack/domain/slack.errors';
import type { SlackChannelsCheck } from '../../slack/domain/slack-channel-watch.policy';
import { CheckSlackChannelsQuery } from '../../slack/queries/check-slack-channels/check-slack-channels.query';
import { BotsChatNotFoundError } from '../application/bots-chat-errors.factory';
import { BotModelAccessResolver } from '../application/turns/bot-model-access.resolver';
import { BotTurnHoldPolicy } from '../application/turns/bot-turn-hold.policy';
import { BOT_STREAM, BOT_TURN_REPOSITORY } from '../bots-chat.di-tokens';
import type { BotTurnRepositoryPort } from '../database/bot-turn.repository.port';
import { routineIsIdle } from '../domain/follow-ups/bot-heartbeat.policy';
import {
  routinePrefix,
  routineSourceKey,
  routineTurn,
} from '../domain/follow-ups/bot-routine.policy';
import type { BotMessageEntity } from '../domain/messages/bot-message.entity';
import type { BotTurnEntity } from '../domain/turns/bot-turn.entity';
import type { BotStreamPort } from './bot-stream.port';

/** The turn a routine's run queues, built at the decision and stored at the launch. */
interface RoutineLaunch {
  turn: BotTurnEntity;
  opening: BotMessageEntity;
}

/**
 * Refusals that mean the routine cannot run now: the bot is gone, or its
 * provider has no credential this server can open, which pauses it rather than fail every hour.
 */
const REFUSALS: Readonly<Record<string, RunRefusal>> = {
  [BotErrors.NOT_FOUND.code]: { reason: 'not_launchable', pause: null },
  [BotErrors.PROVIDER_KEY_MISSING.code]: {
    reason: 'not_launchable',
    pause: 'bot_provider_missing',
  },
};

/** The routine's last turn still waits or runs; never reaches a response, only `refusalOf`. */
class RoutineBusyError extends Error {
  constructor(automationId: AutomationId) {
    super(`Routine ${automationId} still has a turn queued or running`);
  }
}

/**
 * A bot routine's run: one more queued turn of the bot, on its provider, model
 * and effort as they are now, as the routine's owner and within the scopes of
 * the credential that saved it. The turn queue is what holds a busy bot and
 * survives a restart, and the turn's source key makes a run dispatched twice
 * queue it once. A run a Slack message fired starts only while the bot's app
 * can still read that channel; otherwise it is skipped (`slack_access`) and
 * the routine paused (`slack_access_lost`). Its turn is a
 * routine's, not a Slack chat's: nothing it writes is posted to Slack, and it
 * may end with `nothing_to_report`, which leaves no message and notifies nobody.
 */
@Injectable()
export class BotRoutineTarget implements AutomationRunTargetPort<RoutineLaunch> {
  readonly kind = 'bot' as const;

  constructor(
    private readonly access: BotModelAccessResolver,
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    @Inject(BOT_STREAM) private readonly stream: BotStreamPort,
    private readonly hold: BotTurnHoldPolicy,
    private readonly queryBus: QueryBus,
  ) {}

  async decide(context: RunTargetContext): Promise<RunTargetDecision<RoutineLaunch>> {
    const { automation, run, event, now } = context;
    const { target } = automation;
    // allow(plain-error): the registry hands this target only automations whose kind is `bot`
    if (target.kind !== 'bot') throw new Error(`Automation ${automation.id} is not a routine`);
    const { botId } = target;

    // A bot's routines go with it (`ON DELETE CASCADE`), so no model here is
    // a provider with no credential this server can open: pause, until the
    // owner adds one and resumes it, rather than fail every hour.
    const model = await this.access.ownModel(automation.organizationId, botId, now);
    if (!model) return { kind: 'skip', reason: 'not_launchable', pause: 'bot_provider_missing' };

    if (
      event?.source === 'slack' &&
      !(await this.slackReadable(automation.organizationId, botId, event))
    ) {
      // Paused too, with the reason the Routines tab says: Slack's own notice may never come.
      // Not for a channel its triggers stopped watching since the event: that run is only stale.
      const stillWatched = watchesSlackSubject(automation.triggers, event.subjectRef);
      return {
        kind: 'skip',
        reason: 'slack_access',
        pause: stillWatched ? 'slack_access_lost' : null,
      };
    }

    const instructions = composeRunPrompt(automation.revision.prompt, event);
    if (instructions === null) return { kind: 'skip', reason: 'not_launchable', pause: null };

    const idle = await routineIsIdle({ name: automation.name, cause: run.cause }, () =>
      this.turns.findHeartbeatView(
        automation.organizationId,
        botId,
        routinePrefix(automation.id),
        routineSourceKey(automation.id, run.id),
      ),
    );
    if (idle) return { kind: 'skip', reason: 'idle', pause: null };

    const bot = await this.access.bot(automation.organizationId, botId);
    // The provider just refused the account (out of quota, a refused key):
    // the run is skipped, not queued to fail the same way, and the next one
    // tries again once the hold passes (`bot-provider-hold.policy.ts`).
    const held = await this.hold.held(
      {
        organizationId: automation.organizationId,
        botId,
        provider: bot.provider,
        origin: 'routine',
      },
      now,
    );
    if (held) {
      return { kind: 'skip', reason: 'not_launchable', pause: null };
    }
    const trigger = automation.triggers.find((candidate) => candidate.id === run.triggerId);
    return {
      kind: 'launch',
      revisionId: automation.revision.id,
      input: routineTurn(
        {
          organizationId: automation.organizationId,
          botId,
          requestedByUserId: automation.ownerUserId,
          provider: bot.provider,
          model: bot.model ?? botDefaultModel(bot.provider).id,
          effort: bot.effort,
          // A schedule's times are in its zone; anything else, in UTC.
          timeZone: trigger?.timezone ?? null,
          credentialScopes: target.credentialScopes,
        },
        { automationId: automation.id, runId: run.id, name: automation.name, instructions },
      ),
    };
  }

  async launch(context: RunTargetContext, input: RoutineLaunch): Promise<RunDispatchRef> {
    const { turn, opening } = input;
    // A routine whose last turn still waits or runs: the overlap guard, read
    // from the bot's queue, under the same lock that queues this one.
    const busyPrefix =
      context.limits.overlap === 'skip' ? routinePrefix(context.automation.id) : null;
    const { outcome, turnId } = await this.turns.enqueueOnce(turn, opening, null, busyPrefix);
    if (outcome === 'missing') throw new BotsChatNotFoundError();
    if (outcome === 'busy') throw new RoutineBusyError(context.automation.id);
    if (outcome !== 'existing') {
      await this.stream.publish(turn.botId, { type: 'turn', turnId, status: 'queued' });
    }
    return { kind: 'bot_turn', turnId };
  }

  /**
   * Whether the bot's Slack app can still read the channel a message came
   * from, asked again as the run starts: its app the one the trigger was saved
   * against, connected, with the scope, and still in the channel. Access lost
   * since the save is a skip the run's row explains, never a turn.
   */
  private async slackReadable(
    organizationId: OrganizationId,
    botId: BotId,
    event: RunEventView,
  ): Promise<boolean> {
    const channel = event.attributes.channel;
    if (typeof channel !== 'string' || !channel) return false;
    const check = await this.slackChannel(organizationId, botId, channel);
    return (
      check !== null &&
      check.accountId !== null &&
      event.subjectRef === slackSubjectRef(check.accountId, channel) &&
      check.channels[0]?.access === 'readable'
    );
  }

  /** Null for an app that has to be connected again: its token no longer opens (`SLACK_001`). */
  private async slackChannel(
    organizationId: OrganizationId,
    botId: BotId,
    channel: string,
  ): Promise<SlackChannelsCheck | null> {
    try {
      return await this.queryBus.execute<CheckSlackChannelsQuery, SlackChannelsCheck>(
        new CheckSlackChannelsQuery({ organizationId, botId, channels: [channel] }),
      );
    } catch (error) {
      if (error instanceof AppError && error.code === SlackErrors.ACCOUNT_NOT_FOUND.code) {
        return null;
      }
      throw error;
    }
  }

  refusalOf(error: unknown): RunRefusal | null {
    if (error instanceof RoutineBusyError) return { reason: 'overlapping', pause: null };
    return error instanceof AppError ? (REFUSALS[error.code] ?? null) : null;
  }
}
