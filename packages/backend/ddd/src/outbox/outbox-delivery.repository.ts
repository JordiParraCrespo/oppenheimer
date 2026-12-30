import type { DataSource } from 'typeorm';
import { OUTBOX_TABLE, type OutboxMessageRecord } from './outbox-message';

/** What `OutboxService.backlog()` reads, all from one snapshot. */
export interface OutboxBacklog {
  pending: number;
  failed: number;
  /** When the oldest pending row was staged; `null` when nothing is pending. */
  oldestPendingAt: Date | null;
}

/**
 * The delivery state of stored outbox rows: leases, outcomes, retention and
 * the backlog's numbers, each one statement of its own. Internal to
 * `OutboxService`, which stages the rows, picks the limits and decides whether
 * a failure is retried; nothing here joins a caller's transaction or wakes the
 * relay.
 */
export class OutboxDeliveryRepository {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Lease a batch of due rows for `owner`. A single `UPDATE … FROM (SELECT …
   * FOR UPDATE SKIP LOCKED)` claims rows atomically: concurrent relays skip
   * each other's rows instead of blocking or double-delivering, which is what
   * makes the pattern safe under horizontal scaling. Rows whose previous
   * lease (`lockedUntil`) lapsed are claimed again — lease expiry *is* the
   * crash recovery. The attempt counter increments at claim time so a process
   * that dies mid-delivery still consumes an attempt.
   *
   * The inner `SELECT` walks `IDX_outbox_message_pending` (`createdAt`,
   * partial on `status = 'pending'`) in its `ORDER BY`, so it reads the oldest
   * pending rows and stops at `LIMIT` instead of sorting the backlog. None of
   * the columns this sets is indexed, so the lease update can be HOT.
   */
  async claim(owner: string, batchSize: number, leaseMs: number): Promise<OutboxMessageRecord[]> {
    // TypeORM returns `[rows, affectedCount]` for UPDATE on Postgres.
    const [rows]: [OutboxMessageRecord[], number] = await this.dataSource.query(
      `UPDATE "${OUTBOX_TABLE}" AS m
       SET "lockedBy" = $1,
           "lockedUntil" = now() + ($2::int * interval '1 millisecond'),
           "attempts" = m."attempts" + 1
       FROM (
         SELECT "id" FROM "${OUTBOX_TABLE}"
         WHERE "status" = 'pending'
           AND "availableAt" <= now()
           AND ("lockedUntil" IS NULL OR "lockedUntil" <= now())
         ORDER BY "createdAt" ASC
         LIMIT $3
         FOR UPDATE SKIP LOCKED
       ) AS due
       WHERE m."id" = due."id"
       RETURNING m.*`,
      [owner, leaseMs, batchSize],
    );
    return rows;
  }

  /** Renew the leases `owner` still holds among `ids`; the rest are missing from the result. */
  async extendLease(owner: string, ids: readonly string[], leaseMs: number): Promise<string[]> {
    if (ids.length === 0) return [];
    const [rows]: [{ id: string }[], number] = await this.dataSource.query(
      `UPDATE "${OUTBOX_TABLE}"
       SET "lockedUntil" = now() + ($3::int * interval '1 millisecond')
       WHERE "id" = ANY($1) AND "lockedBy" = $2 AND "status" = 'pending'
       RETURNING "id"`,
      [ids, owner, leaseMs],
    );
    return rows.map((row) => row.id);
  }

  /** Finish delivered rows; with `owner`, only those it still leases. Returns the ids it marked. */
  async markProcessed(ids: readonly string[], owner?: string): Promise<string[]> {
    if (ids.length === 0) return [];
    // TypeORM returns `[rows, affectedCount]` for UPDATE on Postgres.
    const [rows]: [{ id: string }[], number] = await this.dataSource.query(
      `UPDATE "${OUTBOX_TABLE}"
       SET "status" = 'processed', "processedAt" = now(), "lockedBy" = NULL, "lockedUntil" = NULL
       WHERE "id" = ANY($1) AND ($2::varchar IS NULL OR "lockedBy" = $2::varchar)
       RETURNING "id"`,
      [ids, owner ?? null],
    );
    return rows.map((row) => row.id);
  }

  /**
   * The batch is picked by `ctid` (the BRIN index on `createdAt` serves the
   * range), so one call locks only its own rows.
   */
  async deleteProcessedBefore(cutoff: Date, batch: number): Promise<number> {
    // TypeORM returns `[rows, affectedCount]` for DELETE on Postgres.
    const [, affected]: [unknown, number] = await this.dataSource.query(
      `DELETE FROM "${OUTBOX_TABLE}"
        WHERE ctid = ANY (ARRAY(
          SELECT ctid FROM "${OUTBOX_TABLE}"
           WHERE "createdAt" < $1 AND "status" = 'processed'
           LIMIT $2
        ))`,
      [cutoff, batch],
    );
    return affected ?? 0;
  }

  /**
   * One statement, so its three numbers come from one snapshot. Future-scheduled
   * rows (`"availableAt" > now()`) are intentionally excluded from
   * `oldestPendingAt` so delayed jobs (stall checks, idle checks, wakes,
   * follow-ups) do not age into stalled-delivery alerts before their scheduled
   * time.
   *
   * Each part reads a partial index and nothing else:
   * `IDX_outbox_message_pending` for the pending count and its oldest due row,
   * `IDX_outbox_message_failed` for the parked count, so a sample costs what
   * the backlog holds, not what the table holds.
   */
  async backlog(): Promise<OutboxBacklog> {
    const rows: { pending: number; failed: number; oldestPendingAt: Date | string | null }[] =
      await this.dataSource.query(
        `SELECT
           (SELECT count(*)::int FROM "${OUTBOX_TABLE}" WHERE "status" = 'pending') AS "pending",
           (SELECT count(*)::int FROM "${OUTBOX_TABLE}" WHERE "status" = 'failed') AS "failed",
           (SELECT min("availableAt") FROM "${OUTBOX_TABLE}" WHERE "status" = 'pending' AND "availableAt" <= now()) AS "oldestPendingAt"`,
      );
    const row = rows[0];
    return {
      pending: row?.pending ?? 0,
      failed: row?.failed ?? 0,
      oldestPendingAt: row?.oldestPendingAt ? new Date(row.oldestPendingAt) : null,
    };
  }

  /**
   * Store the outcome of a failed delivery and release its lease.
   *
   * The update is fenced on the `claim` it came from (its `lockedBy` and
   * `attempts`): if that lease lapsed and another relay claimed the row since,
   * this is a no-op, so a stale failure never releases the other relay's lease
   * or rewinds its backoff.
   */
  async recordFailure(
    claim: Pick<OutboxMessageRecord, 'id' | 'attempts' | 'lockedBy'>,
    outcome: { status: 'pending' | 'failed'; error: string; delayMs: number },
  ): Promise<void> {
    await this.dataSource.query(
      `UPDATE "${OUTBOX_TABLE}"
       SET "status" = $2, "lastError" = $3, "lockedBy" = NULL, "lockedUntil" = NULL,
           "availableAt" = now() + ($4::int * interval '1 millisecond')
       WHERE "id" = $1 AND "attempts" = $5
         AND ($6::varchar IS NULL OR "lockedBy" = $6::varchar)`,
      [
        claim.id,
        outcome.status,
        outcome.error,
        outcome.delayMs,
        claim.attempts,
        claim.lockedBy ?? null,
      ],
    );
  }
}
