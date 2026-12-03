import { Inject, Injectable } from '@nestjs/common';
import type { WorkSessionRepositoryPort } from '../database/work-session.repository.port';
import {
  interactedEntry,
  type SessionInteractionSource,
} from '../domain/session-log-entry.factory';
import type { WorkSessionEntity } from '../domain/work-session.entity';
import { WORK_SESSION_REPOSITORY } from '../sessions.di-tokens';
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

  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
  ) {}

  async recordTerminalInput(sessionId: string, submitted: boolean): Promise<void> {
    const now = Date.now();
    const windowMs = submitted ? TERMINAL_SUBMIT_WINDOW_MS : TERMINAL_INTERACTION_WINDOW_MS;
    if (!this.shouldAttempt(sessionId, now, windowMs)) return;

    const found = await this.sessions.findOneByIdForMachine(sessionId);
    if (found.isNone()) return;
    await this.appendIfStale(found.unwrap(), 'terminal', now, windowMs);
  }

  async recordCloudActivity(
    sessionId: string,
    source: Exclude<SessionInteractionSource, 'terminal'>,
    activityId: string | null,
  ): Promise<void> {
    const now = Date.now();
    const windowMs = activityId ? 0 : CLOUD_ACTIVITY_WINDOW_MS;
    if (windowMs > 0 && !this.shouldAttempt(`${source}:${sessionId}`, now, windowMs)) return;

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
    await this.appendIfStale(session, source, now, windowMs);
  }

  private async appendIfStale(
    session: WorkSessionEntity,
    source: SessionInteractionSource,
    now: number,
    windowMs: number,
  ): Promise<void> {
    const bucket = Math.floor(now / windowMs);
    const key = `session.interacted:${session.id}:${source}:${bucket}`;
    await this.sessions.appendEventsIf(
      session,
      [interactedEntry(key, source)],
      (fold) =>
        fold.state === 'open' &&
        fold.stoppedAt === null &&
        (fold.lastActivityAt === null || now - fold.lastActivityAt.getTime() >= windowMs),
    );
  }

  private shouldAttempt(key: string, now: number, windowMs: number): boolean {
    const previous = this.lastSeen.get(key);
    if (previous !== undefined && now - previous < windowMs) return false;
    this.lastSeen.set(key, now);
    if (this.lastSeen.size > PRUNE_THRESHOLD) {
      for (const [entryKey, timestamp] of this.lastSeen) {
        if (now - timestamp >= TERMINAL_INTERACTION_WINDOW_MS) {
          this.lastSeen.delete(entryKey);
        }
      }
    }
    return true;
  }
}
