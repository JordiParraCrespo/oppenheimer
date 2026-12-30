import { Inject, Injectable, Logger } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { OnEvent } from '@nestjs/event-emitter';
import { Clock, loggedError } from '@oppenheimer/backend-core';
import { SlackAccessLostDomainEvent } from '../../../slack/domain/events/slack-access-lost.domain-event';
import type { SlackChannelsCheck } from '../../../slack/domain/slack-channel-watch.policy';
import { CheckSlackChannelsQuery } from '../../../slack/queries/check-slack-channels/check-slack-channels.query';
import { AUTOMATION_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import type { AutomationEntity } from '../../domain/automation.entity';
import { watchesLostSlackAccess } from '../../domain/runs/fire-guard.policy';
import { slackChannelsOf } from '../../domain/triggers/trigger-config.policy';

type SlackAccessLost = Pick<
  SlackAccessLostDomainEvent,
  'aggregateId' | 'organizationId' | 'botId' | 'cause' | 'channel'
>;

/**
 * A bot's Slack app that can no longer read channels its routines watch
 * (refused, disconnected, or taken out of one) pauses those routines with
 * `slack_access_lost`, which the Routines tab and the bot's chat say: Slack
 * sends nothing from a channel the app cannot read, so a routine left on
 * would look healthy and never run. Idempotent: a routine already paused
 * keeps its reason. One that cannot be saved does not hold back the others; its
 * failure is thrown after them, and the next delivery reads it again.
 *
 * Access can come back, and a delivery can come minutes after it was lost: a
 * routine whose channels the app reads again is left alone, or a late delivery
 * would undo a resume.
 */
@Injectable()
export class SlackAccessLostPausesRoutinesDomainEventHandler {
  private readonly logger = new Logger(SlackAccessLostPausesRoutinesDomainEventHandler.name);

  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly queryBus: QueryBus,
    private readonly clock: Clock,
  ) {}

  @OnEvent(SlackAccessLostDomainEvent.name, { suppressErrors: false })
  async handle(event: SlackAccessLost): Promise<void> {
    const now = this.clock.now().toDate();
    const routines = await this.automations.findRoutinesOfBotForSystem(
      event.organizationId,
      event.botId,
    );
    const watching = routines.filter(
      (routine) =>
        !routine.isPaused &&
        watchesLostSlackAccess(routine.triggers, event.aggregateId, event.channel),
    );
    if (watching.length === 0) return;
    const readable = await this.readableAgain(event, watching);
    let paused = 0;
    const failures: unknown[] = [];
    for (const routine of watching) {
      const lost = event.channel ? [event.channel] : slackChannelsOf(routine.triggers);
      if (lost.every((channel) => readable.has(channel))) continue;
      routine.pause('slack_access_lost', now);
      try {
        await this.automations.saveForSystem(routine);
        paused += 1;
      } catch (error) {
        failures.push(error);
      }
    }
    if (paused > 0) {
      this.logger.log({
        message: 'paused the routines watching Slack channels their app can no longer read',
        botId: event.botId,
        cause: event.cause,
        paused,
      });
    }
    if (failures.length > 0) throw failures[0];
  }

  /**
   * The lost channels the same app reads now. None when Slack cannot be asked: a
   * routine paused wrongly says why and is resumed, one left on wrongly is silent.
   */
  private async readableAgain(
    event: SlackAccessLost,
    watching: readonly AutomationEntity[],
  ): Promise<ReadonlySet<string>> {
    const channels = event.channel
      ? [event.channel]
      : slackChannelsOf(watching.flatMap((routine) => routine.triggers));
    try {
      const check = await this.queryBus.execute<CheckSlackChannelsQuery, SlackChannelsCheck>(
        new CheckSlackChannelsQuery({
          organizationId: event.organizationId,
          botId: event.botId,
          channels,
        }),
      );
      if (check.accountId !== event.aggregateId) return new Set();
      return new Set(
        check.channels.filter(({ access }) => access === 'readable').map(({ channel }) => channel),
      );
    } catch (error) {
      this.logger.warn({
        message: 'could not ask Slack which lost channels are back; pausing their routines',
        botId: event.botId,
        error: loggedError(error),
      });
      return new Set();
    }
  }
}
