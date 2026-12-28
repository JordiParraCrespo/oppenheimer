import { Inject, Injectable, Logger } from '@nestjs/common';
import type { SessionTerminalWatchRepositoryPort } from '../database/session-terminal-watch.repository.port';
import type {
  HostSessionRow,
  WorkSessionRepositoryPort,
} from '../database/work-session.repository.port';
import { SESSION_EVENT_KINDS } from '../domain/session-state.policy';
import { WorkSessionEntity } from '../domain/work-session.entity';
import {
  SESSION_DISPATCH,
  SESSION_TERMINAL_WATCH_REPOSITORY,
  WORK_SESSION_REPOSITORY,
} from '../sessions.di-tokens';
import type { SessionDispatchPort } from './session-dispatch.port';
import { SessionLaunchSpecFactory } from './session-launch.factory';
import type {
  HostReconciliationOutcome,
  SessionReconciliationPort,
} from './session-reconciliation.port';

/**
 * Reconciles a host's hello against the rows, in three cases. A `starting` session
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
 * A session with a **stop still owed** (the fold's `stopOwedSince`) is never launched:
 * one the host runs is sent the stop again, and one it does not has its stop confirmed.
 * Only an owed stop is sent: a session that reads stopped and runs on its host with none
 * owed was started again there, and is left alone. Heartbeats settle stops the same way,
 * since a stop queued on a link already dead is lost without a hello to say so, and the
 * runner reports no stop it was ordered.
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
  ) {}

  async reconcile(
    hostId: string,
    runId: string,
    epoch: number,
    heldSessionIds: readonly string[],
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
      } else if (session.stopOwedSince) {
        if (!held.has(session.id)) await this.confirmStopped(session);
        else if ((await this.dispatch.stop(session)).delivered) outcome.restopped.push(session.id);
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

  async settleStops(hostId: string, heldSessionIds: readonly string[]): Promise<void> {
    const owed = await this.sessions.findStopsOwedForMachine(hostId);
    if (owed.length === 0) return;
    const held = new Set(heldSessionIds);
    for (const session of owed) {
      if (!held.has(session.id)) await this.confirmStopped(session);
      else if (stopIsOverdue(session, new Date())) await this.dispatch.stop(session);
    }
  }

  /**
   * The host was heard not to run it, so its stop is no longer owed. Never for one still
   * starting: its host may be building it, and lists it only once it is up. Written only
   * while that same stop is owed, so a restart in between keeps what it asked for.
   */
  private async confirmStopped(session: WorkSessionEntity): Promise<void> {
    const since = session.stopOwedSince;
    if (!since || session.state === 'starting') return;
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
    const byOrganization = new Map<string, WorkSessionEntity[]>();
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
const STOP_OVERDUE_MS = 30_000;

function stopIsOverdue(session: WorkSessionEntity, now: Date): boolean {
  const since = session.stopOwedSince;
  return since !== null && now.getTime() - since.getTime() >= STOP_OVERDUE_MS;
}
