import { Injectable } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { Clock, Duration } from '@oppenheimer/backend-core';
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

/**
 * A bot's bounded wait on a session inside its turn: it
 * reads the session as the owner every few seconds until its task settles,
 * the session is closed or the deadline passes, and answers in words. A turn
 * that is stopped stops its wait with it. The rules are
 * `bot-session-wait.policy.ts`; this is only the clock and the reads.
 */
@Injectable()
export class BotSessionWaitResolver {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly clock: Clock,
  ) {}

  async wait(
    context: BotToolCallContext,
    sessionId: string,
    seconds: number,
    signal: AbortSignal,
  ): Promise<string> {
    const started = this.clock.now();
    const deadline = started.add(Duration.seconds(seconds));
    for (;;) {
      const session = await this.queryBus.execute<FindSessionQuery, WorkSessionEntity>(
        new FindSessionQuery({ scope: context.owner, sessionId }),
      );
      const outcome = sessionWaitOutcome(waitViewOf(session));
      const now = this.clock.now();
      const waited = Math.round(now.since(started).toSeconds());
      if (
        outcome.settled ||
        now.add(Duration.milliseconds(BOT_SESSION_WAIT_POLL_MS)).isAfter(deadline)
      ) {
        return sessionWaitAnswer(sessionId, outcome, waited);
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
    sessionId: string,
    seconds: number,
    signal: AbortSignal,
  ): Promise<WorkSessionEntity> {
    const deadline = this.clock.now().add(Duration.seconds(seconds));
    for (;;) {
      const session = await this.queryBus.execute<FindSessionQuery, WorkSessionEntity>(
        new FindSessionQuery({ scope: context.owner, sessionId }),
      );
      const settled =
        cloudLinkOf(session) !== null || session.state === 'failed' || session.isResolved;
      if (
        settled ||
        this.clock.now().add(Duration.milliseconds(BOT_SESSION_WAIT_POLL_MS)).isAfter(deadline)
      )
        return session;
      await pause(BOT_SESSION_WAIT_POLL_MS, signal);
    }
  }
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
