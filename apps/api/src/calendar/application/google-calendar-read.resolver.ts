import { Inject, Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import type {
  GoogleCalendarAccountReadStatus,
  GoogleCalendarEventsQueryDto,
} from '@oppenheimer/shared';
import {
  CALENDAR_CONNECTION_REPOSITORY,
  CALENDAR_PROVIDER,
  TOKEN_SEALER,
} from '../calendar.di-tokens';
import type { CalendarConnectionRepositoryPort } from '../database/calendar-connection.repository.port';
import type { CalendarAccountFinding } from '../domain/calendar-account-finding.types';
import type { CalendarConnectionEntity } from '../domain/calendar-connection.entity';
import { dropDuplicateEvents } from '../domain/calendar-event-dedupe.policy';
import { isReadableRange } from '../domain/calendar-range.policy';
import type { ConnectionCalendarEvent } from '../infrastructure/calendar-provider.port';
import {
  CalendarGrantRevokedError,
  type CalendarProviderPort,
} from '../infrastructure/calendar-provider.port';
import type { TokenSealerPort } from '../infrastructure/token-sealer.port';
import {
  CalendarGoogleNotConfiguredError,
  CalendarRangeTooWideError,
} from './calendar-errors.factory';

/** The caller's Google events, and how each account's read went. */
export interface GoogleCalendarEvents {
  events: ConnectionCalendarEvent[];
  accounts: { id: string; status: GoogleCalendarAccountReadStatus; stoppedShort: boolean }[];
}

export interface GoogleCalendarRead extends GoogleCalendarEvents {
  /** What the read taught about the accounts, for its caller to write. */
  findings: CalendarAccountFinding[];
  /** Google's quota problem when it stopped every account: the answer, once the findings are written. */
  limited: AppError | null;
}

interface AccountRead {
  id: string;
  status: GoogleCalendarAccountReadStatus;
  events: ConnectionCalendarEvent[];
  stoppedShort?: boolean;
  limited?: AppError; // Google's quota problem: the answer when every account hit it
  finding?: CalendarAccountFinding;
}

/**
 * Every Google account of the caller's for a range of days, read in parallel
 * and never stored; a meeting two accounts hold is drawn once. A failing
 * account marks only itself: a dropped or unsealable grant is `revoked`,
 * anything else is `error`. It writes nothing: what it learned of an account
 * is in `findings`, which `FindGoogleCalendarEventsCommandHandler` writes. Only a quota that stopped every account is `limited`
 * (`CALENDAR_010`), so the console waits as asked.
 */
@Injectable()
export class GoogleCalendarReadResolver {
  constructor(
    @Inject(CALENDAR_PROVIDER)
    private readonly provider: CalendarProviderPort,
    @Inject(TOKEN_SEALER)
    private readonly sealer: TokenSealerPort,
    @Inject(CALENDAR_CONNECTION_REPOSITORY)
    private readonly connections: CalendarConnectionRepositoryPort,
  ) {}

  async read(scope: AccessScope, range: GoogleCalendarEventsQueryDto): Promise<GoogleCalendarRead> {
    if (!isReadableRange(range.from, range.to)) {
      throw new CalendarRangeTooWideError({ detail: `${range.from} to ${range.to}` });
    }
    if (!this.provider.isConfigured() || !this.sealer.isConfigured()) {
      throw new CalendarGoogleNotConfiguredError();
    }
    const owned = await this.connections.findAllOwn(scope);
    const reads = await Promise.all(owned.map((connection) => this.readAccount(connection, range)));

    const reached = reads.filter((read) => read.status !== 'revoked');
    const limited = reached.flatMap((read) => (read.limited ? [read.limited] : []));

    return {
      events: dropDuplicateEvents(
        reads.flatMap((read) => read.events),
        ({ event }) => event.dedupeKey,
      ),
      accounts: reads.map(({ id, status, stoppedShort = false }) => ({ id, status, stoppedShort })),
      findings: reads.flatMap((read) => (read.finding ? [read.finding] : [])),
      limited: limited.length === reached.length ? (limited[0] ?? null) : null,
    };
  }

  private async readAccount(
    connection: CalendarConnectionEntity,
    range: GoogleCalendarEventsQueryDto,
  ): Promise<AccountRead> {
    const id = connection.id;
    if (!connection.isActive) return { id, status: 'revoked', events: [] };
    let refreshToken: string;
    try {
      refreshToken = this.sealer.open(connection.refreshTokenSealed);
    } catch {
      // Sealed under a key since replaced: only a new grant reads it again.
      return { id, status: 'revoked', events: [], finding: { kind: 'revoked', connection } };
    }
    try {
      const read = await this.provider.listEvents({ connectionId: id, refreshToken }, range);
      const accountSubject = connection.accountSubject === null && read.account?.subject;
      return {
        id,
        status: 'ok',
        events: read.events.map((event) => ({ connectionId: id, event })),
        stoppedShort: read.stoppedShort,
        finding: accountSubject ? { kind: 'identified', connection, accountSubject } : undefined,
      };
    } catch (error) {
      if (error instanceof CalendarGrantRevokedError) {
        return { id, status: 'revoked', events: [], finding: { kind: 'revoked', connection } };
      }
      const limited = error instanceof AppError ? error : undefined;
      return { id, status: 'error', events: [], limited };
    }
  }
}
