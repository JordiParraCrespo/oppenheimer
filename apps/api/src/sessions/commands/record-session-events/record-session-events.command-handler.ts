import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { SessionNamingResolver } from '../../application/naming/session-naming.resolver';
import type {
  RunnerEventAck,
  RunnerSessionEvent,
} from '../../application/runner-events/record-session-events.port';
import type { SessionMeterRepositoryPort } from '../../database/session-meter.repository.port';
import type { WorkSessionRepositoryPort } from '../../database/work-session.repository.port';
import { type MeterReport, takeMeterReports } from '../../domain/usage/session-meter.policy';
import { SESSION_METER_REPOSITORY, WORK_SESSION_REPOSITORY } from '../../sessions.di-tokens';
import { RecordSessionEventsCommand } from './record-session-events.command';

/**
 * Writes a runner's batch into a session's log, folds it onto the row, and answers
 * what is now durable.
 *
 * No controller: the batch arrives over the runner link, and the safety is here, not
 * in the transport: the append checks the session **against the host that presented
 * the credential** (`appendEventsForHost`).
 *
 * Refusal is per row, not per batch: an event the log will never accept is rejected
 * so the runner stops resending it, and a key in neither list should be sent again.
 *
 * Usage reports (`usage.reported`) are taken out first and go to the meter's
 * tables, never the log (`takeMeterReports`), checked against the host the same way.
 */
@CommandHandler(RecordSessionEventsCommand)
export class RecordSessionEventsCommandHandler
  implements ICommandHandler<RecordSessionEventsCommand, RunnerEventAck>
{
  constructor(
    @Inject(WORK_SESSION_REPOSITORY)
    private readonly sessions: WorkSessionRepositoryPort,
    private readonly naming: SessionNamingResolver,
    @Inject(SESSION_METER_REPOSITORY)
    private readonly meter: SessionMeterRepositoryPort,
  ) {}

  async execute(command: RecordSessionEventsCommand): Promise<RunnerEventAck> {
    const { reports, rest } = takeMeterReports(command.events);
    const metered = await this.recordMeter(command, reports);
    if (rest.length === 0) return { batchId: command.batchId, ...metered };
    const logged = await this.appendLog({ ...command, events: rest });
    return {
      batchId: command.batchId,
      accepted: [...metered.accepted, ...logged.accepted],
      rejected: [...metered.rejected, ...logged.rejected],
    };
  }

  /** Usage reports go to the meter's tables, each checked against the host. */
  private async recordMeter(
    { hostId, sessionId }: RecordSessionEventsCommand,
    reports: MeterReport[],
  ): Promise<Omit<RunnerEventAck, 'batchId'>> {
    const ack: Omit<RunnerEventAck, 'batchId'> = { accepted: [], rejected: [] };
    for (const report of reports) {
      const { idempotencyKey } = report;
      if ('refused' in report) {
        ack.rejected.push({ idempotencyKey, reason: report.refused });
      } else if (await this.meter.recordForHost(hostId, sessionId, report.payload)) {
        ack.accepted.push(idempotencyKey);
      } else {
        ack.rejected.push({ idempotencyKey, reason: NOT_THIS_HOSTS });
      }
    }
    return ack;
  }

  private async appendLog(
    command: Pick<RecordSessionEventsCommand, 'hostId' | 'sessionId' | 'events'>,
  ): Promise<Omit<RunnerEventAck, 'batchId'>> {
    const appended = await this.sessions.appendEventsForHost(
      command.hostId,
      command.sessionId,
      command.events.map(toAppend),
    );
    // A session this host does not hold is refused per key rather than by throwing:
    // the runner must learn to stop resending, and an error would have it retry for
    // ever.
    if (appended.isNone()) {
      const reason = NOT_THIS_HOSTS;
      return {
        accepted: [],
        rejected: command.events.map(({ idempotencyKey }) => ({ idempotencyKey, reason })),
      };
    }

    const { session, outcome } = appended.unwrap();

    // Not awaited: naming talks to somebody's inference API (and renaming reads
    // the conversation off the host), and a runner's acknowledgement must not
    // wait on that — or fail because of it.
    void this.naming.nameFromBatch(session, outcome.appended);
    return { accepted: outcome.accepted, rejected: outcome.rejected };
  }
}

const NOT_THIS_HOSTS = 'no such session on this host';

function toAppend(event: RunnerSessionEvent) {
  return {
    idempotencyKey: event.idempotencyKey,
    source: 'runner' as const,
    kind: event.kind,
    payload: parsePayload(event.payload),
    occurredAt: new Date(event.occurredAt),
  };
}

/** The wire's JSON string, as an object. Anything else is kept as the text it was. */
function parsePayload(payload: string): unknown {
  try {
    return JSON.parse(payload);
  } catch {
    return { raw: payload };
  }
}
