import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Clock } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { followedPullEvent } from '../../../github/domain/github-pull-event.policy';
import { ExternalEventReceivedDomainEvent } from '../../../inbound-events/domain/events/external-event-received.domain-event';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import {
  githubWakeText,
  isOwnersOwnWord,
  wakeIds,
} from '../../domain/activity/session-wake.policy';
import type { WorkSessionEntity } from '../../domain/work-session.entity';
import { SESSION_WAKES, WORK_SESSION_REPOSITORY } from '../../sessions.di-tokens';
import type { SessionWakesPort } from '../activity/session-wakes.port';
import { SessionOwnerGithubResolver } from '../session-owner-github.resolver';

/**
 * A GitHub event on a pull request: wake the open sessions in its workspace
 * whose agent asked to be woken by that pull request (`pull.watched`). Each
 * gets one wake, keyed by the
 * stored event, so the outbox's redelivery wakes nobody twice. Our own app's
 * events wake nobody: they are what the sessions did. Nor does a comment or
 * review by the session owner's own GitHub account (`isOwnersOwnWord`): the
 * agent posts with their token, so that is most often the agent itself.
 */
@Injectable()
export class GithubPullWakesDomainEventHandler {
  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
    @Inject(SESSION_WAKES)
    private readonly wakes: SessionWakesPort,
    private readonly owners: SessionOwnerGithubResolver,
    private readonly clock: Clock,
  ) {}

  // `suppressErrors: false`: by default Nest logs a listener's rejection and
  // the outbox marks the event delivered, so a wake whose stage failed would
  // be lost; rethrown, the outbox delivers the event again.
  @OnEvent(ExternalEventReceivedDomainEvent.name, { suppressErrors: false })
  async handle(
    event: Pick<
      ExternalEventReceivedDomainEvent,
      | 'aggregateId'
      | 'organizationId'
      | 'source'
      | 'eventType'
      | 'subjectRef'
      | 'actorLogin'
      | 'actorIsOwnApp'
      | 'actorId'
      | 'attributes'
      | 'metadata'
    >,
  ): Promise<void> {
    const pull = followedPullEvent(event);
    if (!pull) return;
    const { githubRepoId, number, type } = pull;
    const now = this.clock.now().toDate();
    const actor = event.actorId ?? null;
    // Only a comment or a review with an id can be the owner's own word:
    // nothing else reads their accounts, and each owner's are read once.
    const spoken = actor !== null && (type === 'comment' || type === 'review');
    const accounts = new Map<string, Promise<readonly string[]>>();
    const ownerIds = (userId: UserId) => {
      if (!spoken) return Promise.resolve([]);
      const read = accounts.get(userId) ?? this.owners.idsOf(userId);
      accounts.set(userId, read);
      return read;
    };
    const wake = async (session: WorkSessionEntity) => {
      if (isOwnersOwnWord(type, actor, await ownerIds(session.createdByUserId))) return;
      await this.wakes.schedule(
        {
          sessionId: session.id,
          wakeId: wakeIds.github(event.aggregateId),
          source: 'github',
          text: githubWakeText(
            type,
            number,
            event.attributes ?? {},
            event.actorLogin ?? null,
            session.checkouts.find((checkout) => checkout.githubRepoId === githubRepoId)
              ?.repositoryFullName ?? null,
          ),
          attempt: 0,
        },
        now,
        event.metadata.correlationId ?? null,
      );
    };
    // Each wake is an outbox row of its own, so one that fails holds back no
    // other: its failure is thrown after them, and the redelivery tries it again.
    const failures: unknown[] = [];
    const watching = this.sessions.findWatchingPullForSystem(
      event.organizationId,
      githubRepoId,
      number,
    );
    for await (const batch of watching) {
      for (const outcome of await Promise.allSettled(batch.map(wake))) {
        if (outcome.status === 'rejected') failures.push(outcome.reason);
      }
    }
    if (failures.length > 0) throw failures[0];
  }
}
