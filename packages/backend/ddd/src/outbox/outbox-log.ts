/**
 * What the outbox reports, each an event with a fixed message and the fields
 * to find the rows by. A row is named by its id: its payload and its reason
 * never go in the log. `error` is the fault's own message.
 */
export type OutboxLogEvent =
  | { message: 'Outbox claim failed'; error: string }
  | {
      message: 'Outbox could not mark delivered rows processed';
      /** How many rows went out and will go out again when their lease lapses. */
      rows: number;
      error: string;
    }
  | {
      message: 'Outbox delivery failed';
      eventName: string;
      rowId: string;
      /** The request that owed the row, whose own lines carry the same id; null for a sweep's. */
      correlationId: string | null;
      error: string;
    }
  | { message: 'Outbox lease lost on rows still being delivered'; rowIds: string[] }
  | { message: 'Outbox lease renewal failed'; error: string }
  | { message: 'Outbox drain failed; rows stay pending for the next poll'; error: string };

/** The logger the consuming app hands over; Nest's satisfies it. */
export interface OutboxLogger {
  warn(event: OutboxLogEvent): void;
}
