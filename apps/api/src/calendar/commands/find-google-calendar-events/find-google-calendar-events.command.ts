import type { AccessScope } from '@oppenheimer/backend-authz';
import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { GoogleCalendarEventsQueryDto } from '@oppenheimer/shared';

/** The caller's Google Calendars for a range of days, asked of Google now. */
export class FindGoogleCalendarEventsCommand extends CommandBase {
  readonly scope: AccessScope;
  readonly range: GoogleCalendarEventsQueryDto;

  constructor(props: CommandProps<FindGoogleCalendarEventsCommand>) {
    super(props);
    this.scope = props.scope;
    this.range = props.range;
  }
}
