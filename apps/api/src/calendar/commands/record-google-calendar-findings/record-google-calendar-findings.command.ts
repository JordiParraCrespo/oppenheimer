import { CommandBase, type CommandProps } from '@oppenheimer/backend-ddd';
import type { CalendarAccountFinding } from '../../domain/calendar-account-finding.types';

/** Writes what reading a person's Google Calendars taught about their accounts. */
export class RecordGoogleCalendarFindingsCommand extends CommandBase {
  readonly findings: readonly CalendarAccountFinding[];

  constructor(props: CommandProps<RecordGoogleCalendarFindingsCommand>) {
    super(props);
    this.findings = props.findings;
  }
}
