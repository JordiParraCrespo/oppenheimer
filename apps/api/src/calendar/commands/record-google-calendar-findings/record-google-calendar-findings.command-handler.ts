import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { loggedError } from '@oppenheimer/backend-core';
import { CALENDAR_CONNECTION_REPOSITORY } from '../../calendar.di-tokens';
import type { CalendarConnectionRepositoryPort } from '../../database/calendar-connection.repository.port';
import type { CalendarAccountFinding } from '../../domain/calendar-account-finding.types';
import { RecordGoogleCalendarFindingsCommand } from './record-google-calendar-findings.command';

/**
 * Marks each account whose grant is gone, so it is not asked again until the
 * person reconnects it, and keys each row kept without a subject. The second
 * is only upkeep that the next read makes again, so its failure is logged.
 */
@CommandHandler(RecordGoogleCalendarFindingsCommand)
export class RecordGoogleCalendarFindingsCommandHandler
  implements ICommandHandler<RecordGoogleCalendarFindingsCommand, void>
{
  private readonly logger = new Logger(RecordGoogleCalendarFindingsCommandHandler.name);

  constructor(
    @Inject(CALENDAR_CONNECTION_REPOSITORY)
    private readonly connections: CalendarConnectionRepositoryPort,
  ) {}

  async execute({ findings }: RecordGoogleCalendarFindingsCommand): Promise<void> {
    await Promise.all(findings.map((finding) => this.record(finding)));
  }

  private async record(finding: CalendarAccountFinding): Promise<void> {
    const { connection } = finding;
    if (finding.kind === 'revoked') return this.connections.markRevoked(connection);
    try {
      await this.connections.fillSubject(connection, finding.accountSubject);
    } catch (error) {
      this.logger.warn({
        message: 'Google Calendar account left without its subject',
        connectionId: connection.id,
        error: loggedError(error),
      });
    }
  }
}
