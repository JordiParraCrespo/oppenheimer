import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { SlackAccessLostDomainEvent } from '../../../slack/domain/events/slack-access-lost.domain-event';
import { AUTOMATION_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import { watchesLostSlackAccess } from '../../domain/fire-guard.policy';

/**
 * A bot's Slack app that can no longer read channels its routines watch
 * (refused, disconnected, or taken out of one) pauses those routines with
 * `slack_access_lost`, which the Routines tab and the bot's chat say: Slack
 * sends nothing from a channel the app cannot read, so a routine left on
 * would look healthy and never run. Idempotent: a routine already paused
 * keeps its reason. One that cannot be saved does not hold back the others.
 */
@Injectable()
export class SlackAccessLostPausesRoutinesDomainEventHandler {
  private readonly logger = new Logger(SlackAccessLostPausesRoutinesDomainEventHandler.name);

  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
  ) {}

  // `suppressErrors: true`, not settled: delivered again after the owner reconnected
  // the app and resumed a routine, this would pause it again, and nothing stored says
  // whether the app reads a channel now. Until something does, a failure is only logged.
  @OnEvent(SlackAccessLostDomainEvent.name, { suppressErrors: true })
  async handle(
    event: Pick<
      SlackAccessLostDomainEvent,
      'aggregateId' | 'organizationId' | 'botId' | 'cause' | 'channel'
    >,
  ): Promise<void> {
    const now = new Date();
    const routines = await this.automations.findRoutinesOfBotForSystem(
      event.organizationId,
      event.botId,
    );
    let paused = 0;
    const failures: unknown[] = [];
    for (const routine of routines) {
      if (routine.isPaused) continue;
      if (!watchesLostSlackAccess(routine.triggers, event.aggregateId, event.channel)) continue;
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
}
