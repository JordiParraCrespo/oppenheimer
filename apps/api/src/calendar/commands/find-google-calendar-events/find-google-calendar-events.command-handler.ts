import { Inject, Logger } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { loggedError } from '@oppenheimer/backend-core';
import {
  type GoogleCalendarEvents,
  GoogleCalendarReadResolver,
} from '../../application/google-calendar-read.resolver';
import { CALENDAR_CONNECTION_REPOSITORY } from '../../calendar.di-tokens';
import type { CalendarConnectionRepositoryPort } from '../../database/calendar-connection.repository.port';
import type { CalendarAccountFinding } from '../../domain/calendar-account-finding.types';
import { FindGoogleCalendarEventsCommand } from './find-google-calendar-events.command';

/**
 * Reads the caller's Google Calendars and writes what the read taught about
 * their accounts, before it answers or refuses with `CALENDAR_010`. It is a
 * command, not a query: an account whose grant is gone is marked here, so it is
 * not asked again until the person reconnects it. It answers the events because
 * nothing stores them for a query to read back.
 */
@CommandHandler(FindGoogleCalendarEventsCommand)
export class FindGoogleCalendarEventsCommandHandler
  implements ICommandHandler<FindGoogleCalendarEventsCommand, GoogleCalendarEvents>
{
  private readonly logger = new Logger(FindGoogleCalendarEventsCommandHandler.name);

  constructor(
    private readonly calendars: GoogleCalendarReadResolver,
    @Inject(CALENDAR_CONNECTION_REPOSITORY)
    private readonly connections: CalendarConnectionRepositoryPort,
  ) {}

  async execute({ scope, range }: FindGoogleCalendarEventsCommand): Promise<GoogleCalendarEvents> {
    const { events, accounts, findings, limited } = await this.calendars.read(scope, range);
    // Every one is tried, whichever fails, before a failure is raised.
    const recorded = await Promise.allSettled(findings.map((finding) => this.record(finding)));
    for (const one of recorded) if (one.status === 'rejected') throw one.reason;
    if (limited) throw limited;
    return { events, accounts };
  }

  /** Keying a row is only upkeep that the next read makes again, so its failure is logged. */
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
