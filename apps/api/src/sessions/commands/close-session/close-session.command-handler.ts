import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { HostAccessPort } from '../../../hosts/application/access/host-access.port';
import { HOST_ACCESS } from '../../../hosts/hosts.di-tokens';
import type { SessionDispatchPort } from '../../application/launch/session-dispatch.port';
import { SessionLoaderResolver } from '../../application/session-loader.resolver';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import type { SessionCommandResult } from '../../domain/session-command.types';
import { SESSION_EVENT_KINDS } from '../../domain/session-state.policy';
import { WorkSessionEntity } from '../../domain/work-session.entity';
import { SESSION_DISPATCH, WORK_SESSION_REPOSITORY } from '../../sessions.di-tokens';
import { CloseSessionCommand } from './close-session.command';

/**
 * Asks to close a session: push each checkout's branch, then remove the worktrees
 * and prune. **It records a request, not an outcome.**
 *
 * That is why it is shaped like restart, not stop. The host can legitimately refuse:
 * a checkout with unpushed work is not removed unless the caller accepted the loss,
 * `--force` is never passed, and git's words are relayed verbatim. So `session.closed`
 * arrives from the host and the fold moves the row to `resolved` then; resolving here
 * would make the terminal tombstone permanent before anybody looked at the worktrees.
 *
 * `acceptUnpushedWork` rides with the close the runner is sent, and on the log entry:
 * it lets a host remove a dirty worktree. The fold keeps the request as the row's
 * `closeRequest` until the host answers, so with the host offline (or the link lost
 * after the send) the session stays `open` with a close owed, the honest state, which
 * the `host_offline` hint reports and the host's next hello is sent again
 * (`SessionReconciliationResolver`).
 *
 * Asking twice is asking once for a session already resolved: a retry after a lost
 * response is not a conflict.
 *
 * A cloud session left nothing on a host, so its close is recorded whole here:
 * the request and `session.closed` together, with no host to wait for, online or
 * not. Claude Code's stays on claude.ai/code, where it is archived; a vendor's
 * agent stays at its vendor, its page and branch the person's to keep or delete.
 *
 * So is the close of a session whose host was removed: nobody is left to answer it,
 * and what the host still holds stays on that machine.
 */
@CommandHandler(CloseSessionCommand)
export class CloseSessionCommandHandler
  implements ICommandHandler<CloseSessionCommand, SessionCommandResult>
{
  constructor(
    private readonly loader: SessionLoaderResolver,
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
    @Inject(SESSION_DISPATCH)
    private readonly dispatch: SessionDispatchPort,
    @Inject(HOST_ACCESS)
    private readonly hosts: HostAccessPort,
  ) {}

  async execute(command: CloseSessionCommand): Promise<SessionCommandResult> {
    const session = await this.loader.find(command.scope, command.sessionId);
    if (session.isResolved) return { sessionId: session.id, hints: [], settled: true };

    const requested = this.entry(command, SESSION_EVENT_KINDS.CLOSE_REQUESTED, {
      acceptUnpushedWork: command.acceptUnpushedWork,
    });
    const closed = this.entry(command, SESSION_EVENT_KINDS.CLOSED, { by: 'api' });
    if (session.closesWithoutItsHost || (await this.isHostRemoved(command, session))) {
      await this.sessions.appendEvents(session, [requested, closed]);
      return { sessionId: session.id, hints: [], settled: true };
    }

    await this.sessions.appendEvents(session, [requested]);
    // Asked again once the request is stored, for a host removed in between: a removal
    // after this one finds the request and closes the session itself.
    if (await this.isHostRemoved(command, session)) {
      await this.sessions.appendEvents(session, [closed]);
      return { sessionId: session.id, hints: [], settled: true };
    }
    const { hints } = await this.dispatch.close(session, {
      acceptUnpushedWork: command.acceptUnpushedWork,
    });
    return { sessionId: session.id, hints };
  }

  private async isHostRemoved(command: CloseSessionCommand, session: WorkSessionEntity) {
    return session.hostId !== null && (await this.hosts.isRemoved(command.scope, session.hostId));
  }

  private entry(command: CloseSessionCommand, kind: string, payload: unknown) {
    return {
      idempotencyKey: WorkSessionEntity.apiIdempotencyKey(command.id, kind),
      source: 'api' as const,
      kind,
      payload,
    };
  }
}
