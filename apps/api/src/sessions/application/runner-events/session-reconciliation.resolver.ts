import { Inject, Injectable, Logger } from '@nestjs/common';
import { Clock, Duration, Time } from '@oppenheimer/backend-core';
import type { HostId, OrganizationId, SessionId } from '@oppenheimer/shared';
import type { SessionTerminalWatchRepositoryPort } from '../../database/session-terminal-watch.repository.port';
import type {
  HostSessionRow,
  WorkSessionRepositoryPort,
} from '../../database/work-session.repository.port';
import { SESSION_EVENT_KINDS } from '../../domain/session-state.policy';
import { WorkSessionEntity } from '../../domain/work-session.entity';
import {
  SESSION_DISPATCH,
  SESSION_TERMINAL_WATCH_REPOSITORY,
  WORK_SESSION_REPOSITORY,
} from '../../sessions.di-tokens';
import type { SessionDispatchPort } from '../launch/session-dispatch.port';
import { SessionLaunchSpecFactory } from '../launch/session-launch.factory';
import type {
  HostReconciliationOutcome,
  SessionReconciliationPort,
} from './session-reconciliation.port';

/**
 * Reconciles a host's hello against the rows, in four cases. A `starting` session
 * the host does not hold is a launch that never arrived (created while it was offline,
 * or lost with the link) and is dispatched again; the runner is idempotent by session
 * id. An `open` session the host does not hold is one tmux lost (a reboot, a kill) and
 * is recorded stopped, so the console offers Restart, not a live dot for a gone pane.
 * A session with a **close still owed** (the fold's `closeRequest`) is sent the close
 * again, with the `acceptUnpushedWork` it was asked with, whether or not the host holds
 * it: a close lost with the link is otherwise never sent, and the runner answers
 * `session.closed` even for a session it no longer knows. An owed close replaces an
 * owed launch: a session is never built only to be closed. A `failed` session is read
 * for that alone: a person may delete one, and nothing else here concerns it.
 * A session with a **stop still owed** (the fold's `stopOwedSince`) is never launched,
 * and is sent the stop again when the host lists it, or may still be building it: that one
 * is not listed, and the stop ends the build or waits its turn behind it. Never one that has
 * already stopped: a runner takes a stop it had nothing to do for as the reason for the
 * session's next end, and does not report that end. Heartbeats settle the rest
 * (`settleStops`), since the runner reports no stop it was ordered.
 * A started cloud session is never held by its host, so it is never recorded stopped.
 * What the host holds that the rows do not know is logged and left alone: ending
 * someone's work is not a side effect of a hello.
 *
 * The stopped entry is keyed by the runner's `runId` and the link's epoch, and written
 * only while the row is as it was read (`recordStopped`), so a hello retried on its link
 * writes it once, and the same pane lost again after a restart, on a later link of the
 * same runner process, is recorded again rather than merged into the first loss.
 * A close sent twice is harmless for the same reason the runner makes it so.
 * The terminal watches of the live sessions it holds are sent again too: a
 * runner keeps them in memory only.
 */
@Injectable()
export class SessionReconciliationResolver implements SessionReconciliationPort {
  private readonly logger = new Logger(SessionReconciliationResolver.name);

  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
    @Inject(SESSION_DISPATCH)
    private readonly dispatch: SessionDispatchPort,
    private readonly launches: SessionLaunchSpecFactory,
    @Inject(SESSION_TERMINAL_WATCH_REPOSITORY)
    private readonly watches: SessionTerminalWatchRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async reconcile(
    hostId: HostId,
    runId: string,
    epoch: number,
    heldSessionIds: readonly SessionId[],
  ): Promise<HostReconciliationOutcome> {
    const held = new Set(heldSessionIds);
    const rows = await this.sessions.findUnresolvedForHostForMachine(hostId);
    const outcome: HostReconciliationOutcome = {
      redispatched: [],
      stopped: [],
      reclosed: [],
      restopped: [],
    };

    for (const row of rows) {
      const { session } = row;
      if (!held.has(session.id)) {
        if (session.state === 'starting') {
          if (
            !session.closeRequest &&
            // Stopped before the host ever had it: only a restart brings it back.
            session.stoppedAt === null &&
            (await this.launchAgain(row))
          ) {
            outcome.redispatched.push(session.id);
          }
        } else if (
          session.state === 'open' &&
          // A cloud session lives on claude.ai/code: the host never holds it,
          // and its absence from a hello is not a lost pane.
          session.place !== 'cloud' &&
          session.stoppedAt === null &&
          (await this.recordStopped(session, runId, epoch))
        ) {
          outcome.stopped.push(session.id);
        }
      }
      const close = session.closeRequest;
      if (close) {
        const { delivered } = await this.dispatch.close(session, {
          acceptUnpushedWork: close.acceptUnpushedWork,
        });
        if (delivered) outcome.reclosed.push(session.id);
      } else if (session.stopOwedSince && (held.has(session.id) || !seenAtWork(session))) {
        if (await this.stopAgain(session, session.stopOwedSince)) {
          outcome.restopped.push(session.id);
        }
      }
    }

    await this.watchAgain(rows.map((row) => row.session).filter((session) => held.has(session.id)));

    const known = new Set(rows.map((row) => row.session.id));
    const unknown = heldSessionIds.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      this.logger.warn({
        message: 'host holds sessions the rows do not',
        hostId,
        sessions: unknown,
      });
    }
    return outcome;
  }

  /**
   * What a host says it runs, against what reads stopped, once a stop has had time to act.
   * One with the stop owed is sent it again if the host still runs it, and has it confirmed
   * if not. One with none owed that the host runs is running: a restart whose request took
   * the owed stop's place and never reached it, a stop it refused, or one started again on
   * the host itself.
   */
  async settleStops(hostId: HostId, heldSessionIds: readonly SessionId[]): Promise<void> {
    const stopped = await this.sessions.findStoppedToSettleForMachine(hostId, heldSessionIds);
    if (stopped.length === 0) return;
    const held = new Set(heldSessionIds);
    const now = this.clock.now().toDate();
    for (const session of stopped) {
      const owed = session.stopOwedSince;
      if (owed) {
        if (held.has(session.id)) {
          if (past(owed, STOP_OVERDUE, now)) await this.stopAgain(session, owed);
        } else if (absenceMeansStopped(session, owed, now)) {
          await this.confirmStopped(session);
        }
      } else if (session.stoppedAt && past(session.stoppedAt, STOP_OVERDUE, now)) {
        await this.recordRunning(session, session.stoppedAt);
      }
    }
  }

  /**
   * Sent only while that same stop is owed: the rows were read before the ones ahead of
   * it were dispatched, and a restart asked for since must not be followed by the stop.
   */
  private stopAgain(session: WorkSessionEntity, since: Date): Promise<boolean> {
    return this.sessions.whileStopOwed(
      session,
      since,
      async () => (await this.dispatch.stop(session)).delivered,
    );
  }

  /** Written only while the session reads stopped by that same stop, and nobody is deleting it. */
  private async recordRunning(session: WorkSessionEntity, stoppedAt: Date): Promise<void> {
    if (session.closeRequest) return;
    await this.sessions.appendEventsIf(
      session,
      [
        {
          idempotencyKey: WorkSessionEntity.apiIdempotencyKey(
            `running-${stoppedAt.getTime()}`,
            SESSION_EVENT_KINDS.RESTARTED,
          ),
          source: 'api',
          kind: SESSION_EVENT_KINDS.RESTARTED,
          payload: { source: 'reconciliation' },
        },
      ],
      (fold) =>
        fold.state === 'open' &&
        fold.stopOwedSince === null &&
        fold.closeRequest === null &&
        fold.stoppedAt?.getTime() === stoppedAt.getTime(),
    );
  }

  /**
   * The host was heard not to run it, so its stop is no longer owed. Written only while
   * that same stop is owed, so a restart in between keeps what it asked for.
   */
  private async confirmStopped(session: WorkSessionEntity): Promise<void> {
    const since = session.stopOwedSince;
    if (!since) return;
    await this.sessions.appendEventsIf(
      session,
      [
        {
          idempotencyKey: WorkSessionEntity.apiIdempotencyKey(
            `stop-${since.getTime()}`,
            SESSION_EVENT_KINDS.STOP_CONFIRMED,
          ),
          source: 'api',
          kind: SESSION_EVENT_KINDS.STOP_CONFIRMED,
          payload: {},
        },
      ],
      (fold) => fold.stopOwedSince?.getTime() === since.getTime(),
    );
  }

  /**
   * The first task's images ride again with it: the log recorded the ids they were
   * parked under, and the runner pulls what is still waiting.
   */
  private async launchAgain({ session, prompt, images }: HostSessionRow): Promise<boolean> {
    const { delivered } = await this.dispatch.create(
      session,
      await this.launches.build(session, { prompt, images }),
    );
    return delivered;
  }

  /**
   * A runner keeps terminal watches in memory, so every hello is sent the
   * watches of the live sessions it holds again, each with the newest count
   * it reported: a runner that still holds one keeps it, and one that
   * restarted counts on from there, so its next report is past what the bot
   * was told. Best effort: a watch that does not reach the runner now is
   * sent with its next hello.
   */
  private async watchAgain(held: readonly WorkSessionEntity[]): Promise<void> {
    const live = held.filter((session) => session.state === 'open' && session.stoppedAt === null);
    const byOrganization = new Map<OrganizationId, WorkSessionEntity[]>();
    for (const session of live) {
      byOrganization.set(session.organizationId, [
        ...(byOrganization.get(session.organizationId) ?? []),
        session,
      ]);
    }
    for (const [organizationId, sessions] of byOrganization) {
      const watches = await this.watches.findForSessions(
        organizationId,
        sessions.map((session) => session.id),
      );
      for (const watch of watches) {
        const session = sessions.find((candidate) => candidate.id === watch.sessionId);
        if (session) {
          await this.dispatch.watchTerminal(session, {
            watchId: watch.id,
            pattern: watch.pattern,
            count: watch.matches,
          });
        }
      }
    }
  }

  /**
   * The decision was made on the row as it was read at the start, and a
   * reconciliation awaits a dispatch per session, so it is taken again under
   * the row's lock: stopped only if the session is still open and not
   * stopped. A stop, a close, a failure, or another link's reconciliation in
   * between wins, and nothing is written. (Not "nothing recorded since": the
   * runner resends its unacknowledged batches right after hello, and a late
   * entry from the pane before it died says nothing about it being alive.)
   */
  private async recordStopped(
    session: WorkSessionEntity,
    runId: string,
    epoch: number,
  ): Promise<boolean> {
    const appended = await this.sessions.appendEventsIf(
      session,
      [
        {
          idempotencyKey: WorkSessionEntity.apiIdempotencyKey(
            `hello-${runId}-${epoch}`,
            SESSION_EVENT_KINDS.STOPPED,
          ),
          source: 'api',
          kind: SESSION_EVENT_KINDS.STOPPED,
          payload: { source: 'reconciliation', runId },
        },
      ],
      (fold) => fold.state === 'open' && fold.stoppedAt === null,
    );
    return (appended?.accepted.length ?? 0) > 0;
  }
}

/** Two heartbeats: the one after a stop may have been written before the host acted on it. */
const STOP_OVERDUE = Duration.seconds(30);

/** Past any build of a session, for one whose agent was never seen. */
const BUILD_OVER = Duration.hours(1);

function past(since: Date, wait: Duration, now: Date): boolean {
  return Time.fromDate(now).since(Time.fromDate(since)).compareTo(wait) >= 0;
}

/** Its agent was seen once, so its host has finished building it. */
function seenAtWork(session: WorkSessionEntity): boolean {
  return session.lastObservedState !== null;
}

/**
 * A host lists a session only once it is built, though it reports it started
 * long before (the clone comes after). So a session missing from the list has
 * stopped when its agent was seen at work once, or its start failed; for one
 * never seen (a blank terminal, a stop in the middle of the clone), only once
 * no build could still be going. One still `starting` is not on its host.
 */
function absenceMeansStopped(session: WorkSessionEntity, owed: Date, now: Date): boolean {
  if (session.state === 'starting') return false;
  const built = seenAtWork(session) || session.state === 'failed';
  return past(owed, built ? STOP_OVERDUE : BUILD_OVER, now);
}
