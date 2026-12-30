import { Inject, Injectable } from '@nestjs/common';
import { Duration, Time } from '@oppenheimer/backend-core';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import {
  interactedEntry,
  type SessionInteractionSource,
} from '../../domain/session-log-entry.factory';
import type { WorkSessionEntity } from '../../domain/work-session.entity';
import { WORK_SESSION_REPOSITORY } from '../../sessions.di-tokens';
import type { SessionInteractionPort } from './session-interaction.port';

/** Coalesces continuous terminal typing to at most one activity event per minute. */
export const TERMINAL_INTERACTION_WINDOW_MS = 60_000;
/** Prompt submissions (`\r`/`\n`) land promptly while coalescing multi-line pastes. */
export const TERMINAL_SUBMIT_WINDOW_MS = 5_000;
/** Coalesces streaming cloud chat batches to at most one activity event per minute. */
export const CLOUD_ACTIVITY_WINDOW_MS = 60_000;

const PRUNE_THRESHOLD = 512;

/**
 * Throttles `session.interacted` writes in memory and enforces the same window
 * under the session's row lock (`appendEventsIf`) so multiple API replicas and
 * runner-reported touches never double-write.
 */
@Injectable()
export class SessionInteractionResolver implements SessionInteractionPort {
  private readonly lastSeen = new Map<string, number>();
  private readonly inFlight = new Set<string>();

  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
  ) {}

  async recordTerminalInput(sessionId: string, submitted: boolean): Promise<void> {
    const now = Date.now();
    const windowMs = submitted ? TERMINAL_SUBMIT_WINDOW_MS : TERMINAL_INTERACTION_WINDOW_MS;
    if (this.isThrottled(sessionId, now, windowMs)) return;

    const flightKey = `${sessionId}:${submitted ? 'submit' : 'key'}`;
    if (this.inFlight.has(flightKey)) return;
    this.inFlight.add(flightKey);
    try {
      const found = await this.sessions.findOneByIdForMachine(sessionId);
      if (found.isNone()) return;
      const session = found.unwrap();
      const outcome = await this.appendIfStale(session, 'terminal', now, windowMs);
      // Stamp after a committed read/write so a failed DB call never poisons
      // retries, and a throttled no-op keeps the real `lastActivityAt` rather
      // than masking a `submitted: true` Enter press 5 seconds later.
      const seenAt = outcome ? now : (session.lastActivityAt?.getTime() ?? now);
      this.recordSeen(sessionId, seenAt, now);
    } finally {
      this.inFlight.delete(flightKey);
    }
  }

  async recordCloudActivity(
    sessionId: string,
    source: Exclude<SessionInteractionSource, 'terminal'>,
    activityId: string | null,
  ): Promise<void> {
    const now = Date.now();
    const windowMs = activityId ? 0 : CLOUD_ACTIVITY_WINDOW_MS;
    const throttleKey = `${source}:${sessionId}`;
    if (windowMs > 0 && this.isThrottled(throttleKey, now, windowMs)) return;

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
    const outcome = await this.appendIfStale(session, source, now, windowMs);
    const seenAt = outcome ? now : (session.lastActivityAt?.getTime() ?? now);
    this.recordSeen(throttleKey, seenAt, now);
  }

  private async appendIfStale(
    session: WorkSessionEntity,
    source: SessionInteractionSource,
    now: number,
    windowMs: number,
  ) {
    const bucket = Math.floor(now / windowMs);
    const key = `session.interacted:${session.id}:${source}:${bucket}`;
    return this.sessions.appendEventsIf(
      session,
      [interactedEntry(key, source)],
      (fold) =>
        fold.state === 'open' &&
        fold.stoppedAt === null &&
        (fold.lastActivityAt === null ||
          Time.fromEpochMilliseconds(now)
            .since(Time.fromDate(fold.lastActivityAt))
            .compareTo(Duration.milliseconds(windowMs)) >= 0),
    );
  }

  private isThrottled(key: string, now: number, windowMs: number): boolean {
    const previous = this.lastSeen.get(key);
    return previous !== undefined && now - previous < windowMs;
  }

  private recordSeen(key: string, seenAt: number, now: number): void {
    this.lastSeen.set(key, seenAt);
    if (this.lastSeen.size > PRUNE_THRESHOLD) {
      for (const [entryKey, timestamp] of this.lastSeen) {
        if (now - timestamp >= TERMINAL_INTERACTION_WINDOW_MS) {
          this.lastSeen.delete(entryKey);
        }
      }
    }
  }
}
