import { OutboxMessageSchema } from '@oppenheimer/backend-ddd';
import {
  DataSource,
  type EntitySubscriberInterface,
  type MixedList,
  type QueryEvent,
} from 'typeorm';
import { createTestDatabase } from '../../__tests__/integration-services';

interface Armed {
  statement: RegExp;
  /** How many matching statements to let through first. */
  skip: number;
  write: () => Promise<unknown>;
}

/**
 * A second writer that lands inside a read-then-write, on a database of the
 * file's own and without a sleep deciding the order. The code under test runs
 * on `subject`; `during` starts the other write, on a connection of its own,
 * as soon as the subject's statement has answered, and holds the subject there
 * until that write has committed or is waiting on a lock the subject took. So
 * a stale copy is always stale by the time it is written back, and a locked
 * one is shown to hold the other writer off.
 */
export class InterleavedWrites implements EntitySubscriberInterface {
  private armed: Armed | undefined;
  private other: Promise<unknown> | undefined;

  private constructor(
    readonly subject: DataSource,
    /** The other writer's connections, and the ones a spec seeds and reads through. */
    readonly rival: DataSource,
  ) {}

  static async open(entities: MixedList<new () => object>): Promise<InterleavedWrites> {
    const { url } = await createTestDatabase();
    const connect = () =>
      new DataSource({
        type: 'postgres',
        url,
        entities: [...Object.values(entities), OutboxMessageSchema],
      }).initialize();
    const writes = new InterleavedWrites(await connect(), await connect());
    writes.subject.subscribers.push(writes);
    return writes;
  }

  async close(): Promise<void> {
    await this.subject.destroy();
    await this.rival.destroy();
  }

  /**
   * Runs `work`, with `write` landing after its first statement that matches
   * (or after a later one, with `skip`), and answers once both are done. A
   * statement that never comes fails the call: the race was not exercised.
   */
  async during<T>(
    work: () => Promise<T>,
    { after, skip = 0, write }: { after: RegExp; skip?: number; write: () => Promise<unknown> },
  ): Promise<T> {
    this.armed = { statement: after, skip, write };
    this.other = undefined;
    const [outcome] = await Promise.allSettled([work()]);
    const missed = this.armed !== undefined;
    this.armed = undefined;
    await this.other;
    if (missed) throw new Error(`No statement matched ${after}: the other write never ran`);
    if (outcome.status === 'rejected') throw outcome.reason;
    return outcome.value;
  }

  afterQuery({ query }: QueryEvent<unknown>): Promise<void> | undefined {
    if (!this.armed?.statement.test(query)) return undefined;
    if (this.armed.skip > 0) {
      this.armed.skip -= 1;
      return undefined;
    }
    const { write } = this.armed;
    this.armed = undefined;
    return this.landOrBlock(write);
  }

  private async landOrBlock(write: () => Promise<unknown>): Promise<void> {
    let settled = false;
    this.other = write().finally(() => {
      settled = true;
    });
    // `during` awaits it and reports its failure; this keeps it from being unhandled until then.
    this.other.catch(() => undefined);
    while (!settled && !(await this.someoneIsBlocked())) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  private async someoneIsBlocked(): Promise<boolean> {
    const [{ blocked }] = await this.rival.query(
      `SELECT EXISTS (SELECT 1 FROM pg_stat_activity
                       WHERE datname = current_database()
                         AND cardinality(pg_blocking_pids(pid)) > 0) AS blocked`,
    );
    return blocked;
  }

  /** The names of the events staged for `aggregateId`, oldest first. */
  async eventsOf(aggregateId: string): Promise<string[]> {
    const rows: { eventName: string }[] = await this.rival.query(
      `SELECT "eventName" FROM "outbox_message" WHERE "aggregateId" = $1 ORDER BY "createdAt"`,
      [aggregateId],
    );
    return rows.map((row) => row.eventName);
  }

  /** Runs `work` while the outbox refuses every row, so staging an event fails its transaction. */
  async whileTheOutboxRefuses(work: () => Promise<void>): Promise<void> {
    await this.rival.query(
      `ALTER TABLE "outbox_message" ADD CONSTRAINT "refuse_all" CHECK (false) NOT VALID`,
    );
    try {
      await work();
    } finally {
      await this.rival.query(`ALTER TABLE "outbox_message" DROP CONSTRAINT "refuse_all"`);
    }
  }
}
