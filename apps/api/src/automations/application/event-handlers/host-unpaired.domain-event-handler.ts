import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Clock } from '@oppenheimer/backend-core';
import { HostUnpairedDomainEvent } from '../../../hosts/domain/events/host-unpaired.domain-event';
import { AUTOMATION_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';

/**
 * Removing a host pauses the automations that run on it (Settings: "automations
 * targeting it are paused"): they would otherwise fire, fail at dispatch, and
 * be paused one by one on their next trigger. Idempotent — an automation already
 * paused keeps its reason. One that cannot be saved does not hold back the rest; its
 * failure is thrown after them, and the next delivery reads it again.
 */
@Injectable()
export class HostUnpairedPausesAutomationsDomainEventHandler {
  private readonly logger = new Logger(HostUnpairedPausesAutomationsDomainEventHandler.name);

  constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly clock: Clock,
  ) {}

  @OnEvent(HostUnpairedDomainEvent.name, { suppressErrors: false })
  async handle(event: Pick<HostUnpairedDomainEvent, 'aggregateId'>): Promise<void> {
    const now = this.clock.now().toDate();
    const affected = await this.automations.findLiveOnHostForSystem(event.aggregateId);
    let paused = 0;
    const failures: unknown[] = [];
    for (const automation of affected) {
      if (automation.isPaused) continue;
      automation.pause('host_unpaired', now);
      try {
        await this.automations.saveForSystem(automation);
        paused += 1;
      } catch (error) {
        failures.push(error);
      }
    }
    if (paused > 0) {
      this.logger.log({
        message: 'paused the automations of a removed host',
        hostId: event.aggregateId,
        paused,
      });
    }
    if (failures.length > 0) throw failures[0];
  }
}
