import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { HostUnpairedDomainEvent } from '../../../hosts/domain/events/host-unpaired.domain-event';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import { SESSION_EVENT_KINDS } from '../../domain/session-state.policy';
import { WorkSessionEntity } from '../../domain/work-session.entity';
import { WORK_SESSION_REPOSITORY } from '../../sessions.di-tokens';

/**
 * Stops every session that runs on a host the moment the host is removed; the remove dialog
 * promises its sessions "are stopped and their terminals closed; logs are kept".
 *
 * Stop, not close: a close pushes branches and removes worktrees, which only the host
 * can do, and the host is gone. Only a session somebody already asked to close is
 * closed, since its host will never answer. Stopped is what the control plane decides alone
 * (`StopSessionCommandHandler`), so each session keeps its checkouts and log; the
 * relay closing the link ends the tmux sessions on a runner that is still up.
 *
 * A removal that asked for the machine to be cleaned up is not a stop:
 * `HostUnpairedClosesSessionsDomainEventHandler` closes its sessions instead.
 *
 * Delivery is at least once, so the entry is keyed by the domain event's id. Nothing
 * is dispatched: the host was just told, terminally, that it is no longer one.
 *
 * One session that cannot be stopped does not hold back the rest; its failure is
 * thrown after them, and the next delivery passes over what already ended.
 */
@Injectable()
export class HostUnpairedStopsSessionsDomainEventHandler {
  private readonly logger = new Logger(HostUnpairedStopsSessionsDomainEventHandler.name);

  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
  ) {}

  @OnEvent(HostUnpairedDomainEvent.name, { suppressErrors: false })
  async handle(event: Pick<HostUnpairedDomainEvent, 'id' | 'aggregateId' | 'wipe'>): Promise<void> {
    if (event.wipe) return;
    const failures: unknown[] = [];
    const ended = { [SESSION_EVENT_KINDS.STOPPED]: 0, [SESSION_EVENT_KINDS.CLOSED]: 0 };
    for await (const batch of this.sessions.findUnresolvedOnHostForSystem(event.aggregateId)) {
      for (const session of batch) {
        const kind = session.endWithoutItsHost;
        if (kind === null) continue;
        try {
          await this.sessions.appendEvents(session, [
            {
              idempotencyKey: WorkSessionEntity.apiIdempotencyKey(event.id, kind),
              source: 'api',
              kind,
              payload: { requestedBy: 'host.unpaired' },
            },
          ]);
          ended[kind] += 1;
        } catch (error) {
          failures.push(error);
        }
      }
    }
    const stopped = ended[SESSION_EVENT_KINDS.STOPPED];
    const closed = ended[SESSION_EVENT_KINDS.CLOSED];
    if (stopped + closed > 0) {
      this.logger.log({
        message: 'ended the sessions of a removed host',
        hostId: event.aggregateId,
        stopped,
        closed,
      });
    }
    if (failures.length > 0) throw failures[0];
  }
}
