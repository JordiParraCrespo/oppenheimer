import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CloudSessionState } from '@oppenheimer/shared';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import { cloudObservedEntry, cloudReportRefusal } from '../../domain/session-log-entry.factory';
import type { WorkSessionEntity } from '../../domain/work-session.entity';
import { WORK_SESSION_REPOSITORY } from '../../sessions.di-tokens';
import { RecordCloudStatusCommand } from './record-cloud-status.command';

export interface RecordCloudStatusResult {
  /** How many of the reported sessions this workspace launched and still has. */
  matched: number;
}

/**
 * Records the browser extension's view of the person's Claude Code cloud
 * sessions as `agent.observed`, for the ones this workspace launched; the rest
 * are not this API's to know about, and are dropped unread. The vocabulary
 * and the entry are the domain's (`session-log-entry.factory.ts`).
 *
 * The extension reports every minute, so an entry is written only when it says
 * something new (`cloudReportRefusal`), asked of the copy read and again of the
 * row under its lock: another report, a close or a deletion can land in between.
 */
@CommandHandler(RecordCloudStatusCommand)
export class RecordCloudStatusCommandHandler
  implements ICommandHandler<RecordCloudStatusCommand, RecordCloudStatusResult>
{
  private readonly logger = new Logger(RecordCloudStatusCommandHandler.name);

  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
  ) {}

  async execute(command: RecordCloudStatusCommand): Promise<RecordCloudStatusResult> {
    const reported = new Map(
      command.report.sessions.map((entry) => [entry.cloudSessionId, entry.state]),
    );
    const sessions = await this.sessions.findCloudByCloudIds(command.scope, [...reported.keys()]);

    let matched = 0;
    for (const session of sessions) {
      const cloudState = session.cloudSessionId ? reported.get(session.cloudSessionId) : undefined;
      if (!cloudState) continue;
      const outcome = await this.record(command.id, session, cloudState);
      if (outcome !== 'deleted') matched += 1;
    }
    return { matched };
  }

  /** What became of one session's report; a loss to another writer is logged and never thrown, so the rest goes on. */
  private async record(
    commandId: string,
    session: WorkSessionEntity,
    cloudState: CloudSessionState,
  ): Promise<'recorded' | 'closed' | 'repeat' | 'deleted'> {
    const known = cloudReportRefusal(session.fold, cloudState);
    if (known) return known;
    // The rule is asked again of the row under its lock; it is never asked of one that is gone.
    const locked: { refusal: ReturnType<typeof cloudReportRefusal> | 'deleted' } = {
      refusal: 'deleted',
    };
    await this.sessions.appendEventsIf(
      session,
      [cloudObservedEntry(commandId, session, cloudState)],
      (fold) => {
        locked.refusal = cloudReportRefusal(fold, cloudState);
        return locked.refusal === null;
      },
    );
    if (locked.refusal === null) return 'recorded';
    this.logger.log({
      message: 'A cloud session changed before its report could be recorded',
      sessionId: session.id,
      reason: locked.refusal,
    });
    return locked.refusal;
  }
}
