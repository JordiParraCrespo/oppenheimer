import { Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { Duration } from '@oppenheimer/backend-core';
import type { SessionId } from '@oppenheimer/shared';
import type { WorkSessionEntity } from '../../../../../sessions/domain/work-session.entity';
import { FindSessionQuery } from '../../../../../sessions/queries/find-session/find-session.query';
import type { BotToolCallContext } from '../../../../application/tools/bot-tool.factory';
import {
  BOT_SESSION_WAIT_POLL_MS,
  sessionWaitAnswer,
  sessionWaitOutcome,
  waitViewOf,
} from '../../domain/sessions/bot-session-wait.policy';
import { cloudLinkOf } from './bot-cloud-session.policy';

const MS_PER_SECOND = Duration.seconds(1).toMilliseconds();

/**
 * A bot's bounded wait on a session inside its turn: it
 * reads the session as the owner every few seconds until its task settles,
 * the session is closed or the deadline passes, and answers in words. A turn
 * that is stopped stops its wait with it. The rules are
 * `bot-session-wait.policy.ts`; this is only the time that passes, on the
 * monotonic clock, and the reads.
 */
@Injectable()
export class BotSessionWaitResolver {
  constructor(private readonly queryBus: QueryBus) {}

  async wait(
    context: BotToolCallContext,
    sessionId: SessionId,
    seconds: number,
    signal: AbortSignal,
  ): Promise<string> {
    const started = performance.now();
    for (;;) {
      const session = await this.queryBus.execute<FindSessionQuery, WorkSessionEntity>(
        new FindSessionQuery({ scope: context.owner, sessionId }),
      );
      const outcome = sessionWaitOutcome(waitViewOf(session));
      const waitedMs = performance.now() - started;
      if (outcome.settled || !hasTimeForAnotherRead(waitedMs, seconds)) {
        return sessionWaitAnswer(sessionId, outcome, Math.round(waitedMs / MS_PER_SECOND));
      }
      await pause(BOT_SESSION_WAIT_POLL_MS, signal);
    }
  }

  /**
   * A cloud session as it stands once its host has started it
   * (`sessions_start`): read as the owner until it has a link at its
   * vendor (the id its host reported, or the page a launching vendor gave,
   * there at once), the start fails or the session closes, or
   * `seconds` pass. The last read is the answer either way; the caller says
   * what it shows.
   */
  async cloudStart(
    context: BotToolCallContext,
    sessionId: SessionId,
    seconds: number,
    signal: AbortSignal,
  ): Promise<WorkSessionEntity> {
    const started = performance.now();
    for (;;) {
      const session = await this.queryBus.execute<FindSessionQuery, WorkSessionEntity>(
        new FindSessionQuery({ scope: context.owner, sessionId }),
      );
      const settled =
        cloudLinkOf(session) !== null || session.state === 'failed' || session.isResolved;
      if (settled || !hasTimeForAnotherRead(performance.now() - started, seconds)) return session;
      await pause(BOT_SESSION_WAIT_POLL_MS, signal);
    }
  }
}

/** Whether the next read would still land inside a wait of `seconds`. */
function hasTimeForAnotherRead(waitedMs: number, seconds: number): boolean {
  return waitedMs + BOT_SESSION_WAIT_POLL_MS <= Duration.seconds(seconds).toMilliseconds();
}

/** Waits `ms`, or rejects the moment `signal` aborts. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, ms);
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener('abort', stop, { once: true });
  });
}
