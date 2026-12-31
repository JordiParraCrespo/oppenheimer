import type { CalendarConnectionEntity } from './calendar-connection.entity';

/**
 * What a read of Google taught about an account, for a command to write: its
 * grant is gone, or which account a row kept without a subject is. It holds
 * the connection as it was read, so one reconnected meanwhile is left alone.
 */
export type CalendarAccountFinding =
  | { kind: 'revoked'; connection: CalendarConnectionEntity }
  | { kind: 'identified'; connection: CalendarConnectionEntity; accountSubject: string };
