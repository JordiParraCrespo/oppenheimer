import type { AccessScope } from '@oppenheimer/backend-authz';
import type { AppError } from '@oppenheimer/backend-core';
import { QueryBase } from '@oppenheimer/backend-ddd';
import type {
  GoogleCalendarAccountReadStatus,
  GoogleCalendarEventsQueryDto,
} from '@oppenheimer/shared';
import type { CalendarAccountFinding } from '../../domain/calendar-account-finding.types';
import type { ConnectionCalendarEvent } from '../../infrastructure/calendar-provider.port';

/** What a read of the person's Google accounts answers. */
export interface GoogleCalendarEventsRead {
  events: ConnectionCalendarEvent[];
  accounts: { id: string; status: GoogleCalendarAccountReadStatus; stoppedShort: boolean }[];
  /** What the read taught about the accounts, for a command to write. */
  findings: CalendarAccountFinding[];
  /** Google's quota problem when it stopped every account: the answer, once the findings are written. */
  limited: AppError | null;
}

export class FindGoogleCalendarEventsQuery extends QueryBase {
  readonly scope: AccessScope;
  readonly range: GoogleCalendarEventsQueryDto;

  constructor(props: { scope: AccessScope; range: GoogleCalendarEventsQueryDto }) {
    super();
    this.scope = props.scope;
    this.range = props.range;
  }
}
