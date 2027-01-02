import { Inject, Injectable } from '@nestjs/common';
import { Clock, Duration, Time } from '@oppenheimer/backend-core';
import type { SessionId } from '@oppenheimer/shared';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import {
  interactedEntry,
  type SessionInteractionSource,
} from '../../domain/session-log-entry.factory';
import type { WorkSessionEntity } from '../../domain/work-session.entity';
import { WORK_SESSION_REPOSITORY } from '../../sessions.di-tokens';
import type { SessionInteractionPort } from './session-interaction.port';

/** Coalesces continuous terminal typing to at most one activity event per minute. */
export const TERMINAL_INTERACTION_WINDOW = Duration.minutes(1);
/** Prompt submissions (`\r`/`\n`) land promptly while coalescing multi-line pastes. */
export const TERMINAL_SUBMIT_WINDOW = Duration.seconds(5);
/** Coalesces streaming cloud chat batches to at most one activity event per minute. */
export const CLOUD_ACTIVITY_WINDOW = Duration.minutes(1);

const PRUNE_THRESHOLD = 512;

/**
 * Throttles `session.interacted` writes in memory and enforces the same window
 * under the session's row lock (`appendEventsIf`) so multiple API replicas and
 * runner-reported touches never double-write.
 */
@Injectable()
export class SessionInteractionResolver implements SessionInteractionPort {
  private readonly lastSeen = new Map<string, Time>();
  private readonly inFlight = new Set<string>();

  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async recordTerminalInput(sessionId: SessionId, submitted: boolean): Promise<void> {
    const now = this.clock.now();
    const window = submitted ? TERMINAL_SUBMIT_WINDOW : TERMINAL_INTERACTION_WINDOW;
    if (this.isThrottled(sessionId, now, window)) return;

    const flightKey = `${sessionId}:${submitted ? 'submit' : 'key'}`;
    if (this.inFlight.has(flightKey)) return;
    this.inFlight.add(flightKey);
    try {
      const found = await this.sessions.findOneByIdForMachine(sessionId);
      if (found.isNone()) return;
      const session = found.unwrap();
      const outcome = await this.appendIfStale(session, 'terminal', now, window);
      // Stamp after a committed read/write so a failed DB call never poisons
      // retries, and a throttled no-op keeps the real `lastActivityAt` rather
      // than masking a `submitted: true` Enter press 5 seconds later.
      const seenAt = outcome ? now : lastActivityOf(session, now);
      this.recordSeen(sessionId, seenAt, now);
    } finally {
      this.inFlight.delete(flightKey);
    }
  }

  async recordCloudActivity(
    sessionId: SessionId,
    source: Exclude<SessionInteractionSource, 'terminal'>,
    activityId: string | null,
  ): Promise<void> {
    const now = this.clock.now();
    const throttleKey = `${source}:${sessionId}`;
    if (!activityId && this.isThrottled(throttleKey, now, CLOUD_ACTIVITY_WINDOW)) return;

    const found = await this.sessions.findOneByIdForMachine(sessionId);
    if (found.isNone()) return;
    const session = found.unwrap();
    if (activityId) {
      await this.sessions.appendEventsIf(
        session,
        [interactedEntry(`session.interacted:${session.id}:${source}:${activityId}`, source)],
        (fold) => fold.state === 'open' && fold.stoppedAt === null,
      );
      return;
    }
    const outcome = await this.appendIfStale(session, source, now, CLOUD_ACTIVITY_WINDOW);
    const seenAt = outcome ? now : lastActivityOf(session, now);
    this.recordSeen(throttleKey, seenAt, now);
  }

  private async appendIfStale(
    session: WorkSessionEntity,
    source: SessionInteractionSource,
    now: Time,
    window: Duration,
  ) {
    const bucket = Math.floor(now.toEpochMilliseconds() / window.toMilliseconds());
    const key = `session.interacted:${session.id}:${source}:${bucket}`;
    return this.sessions.appendEventsIf(
      session,
      [interactedEntry(key, source)],
      (fold) =>
        fold.state === 'open' &&
        fold.stoppedAt === null &&
        (fold.lastActivityAt === null ||
          now.since(Time.fromDate(fold.lastActivityAt)).compareTo(window) >= 0),
    );
  }

  private isThrottled(key: string, now: Time, window: Duration): boolean {
    const previous = this.lastSeen.get(key);
    return previous !== undefined && now.since(previous).compareTo(window) < 0;
  }

  private recordSeen(key: string, seenAt: Time, now: Time): void {
    this.lastSeen.set(key, seenAt);
    if (this.lastSeen.size > PRUNE_THRESHOLD) {
      for (const [entryKey, at] of this.lastSeen) {
        if (now.since(at).compareTo(TERMINAL_INTERACTION_WINDOW) >= 0) {
          this.lastSeen.delete(entryKey);
        }
      }
    }
  }
}

function lastActivityOf(session: WorkSessionEntity, now: Time): Time {
  return session.lastActivityAt ? Time.fromDate(session.lastActivityAt) : now;
}
