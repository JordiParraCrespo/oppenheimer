import type { MigrationInterface, QueryRunner } from 'typeorm';
import { foldSessionLog, type SessionLogEntry } from '../../domain/session-state.policy';
import { sessionIdleCheckAt } from '../../domain/session-unattended.policy';

/** The default threshold; a deployment set higher is served by the check, which re-reads it and reschedules. */
const UNATTENDED_AFTER_MINUTES = 10;
/** Open sessions read per round trip; each one's log is then read on its own. */
const BATCH = 200;

/**
 * Every open session is reminded once it has been quiet past the threshold,
 * whatever its state, unless its agent is working, it is being closed or it is
 * resolved (`session-unattended.policy.ts`). Blocked, stopped, failed and
 * never-ready sessions were left out before, and the fold now starts the quiet
 * clock on a request, a retried start, the first failure and the first stop.
 *
 * So each open session's log is replayed through the fold itself
 * (`foldSessionLog`), and its stored `lastActivityAt`/`lastActivitySeq` set to
 * what the replay gives: the projection is the log's, with no second copy of
 * which events start the clock to drift from it. Resolved sessions are
 * tombstones nothing reminds, and are left as they are.
 *
 * Then, for each session the replay finds eligible and not yet past the
 * threshold, it stages the idle check `sessionIdleCheckAt` names, unless one
 * for the same activity is already pending and due no later. A check staged
 * under the old 30-minute threshold is due later, so it gets the earlier one
 * beside it. A session already past the threshold needs no job: the reminder
 * is computed on every read.
 *
 * The replay reads the fold as it is when this runs. A fresh database has no
 * sessions, so a later change to the fold never makes this write anything new.
 */
export class RemindEveryOpenSession1796338232798 implements MigrationInterface {
  name = 'RemindEveryOpenSession1796338232798';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const now = new Date();
    let after = '00000000-0000-0000-0000-000000000000';
    for (;;) {
      const sessions: { id: string; organizationId: string }[] = await queryRunner.query(
        `SELECT "id", "organizationId" FROM work_session
          WHERE "state" <> 'resolved' AND "id" > $1
          ORDER BY "id" LIMIT $2`,
        [after, BATCH],
      );
      if (sessions.length === 0) return;
      for (const session of sessions) {
        await this.remind(queryRunner, session, now);
      }
      after = sessions[sessions.length - 1].id;
    }
  }

  public async down(): Promise<void> {
    // The replayed clocks are what the fold folds; nothing to put back.
  }

  private async remind(
    queryRunner: QueryRunner,
    session: { id: string; organizationId: string },
    now: Date,
  ): Promise<void> {
    const rows: { seq: number; kind: string; payload: unknown; occurredAt: Date | string }[] =
      await queryRunner.query(
        `SELECT "seq", "kind", "payload", "occurredAt" FROM work_session_event
          WHERE "sessionId" = $1 ORDER BY "seq"`,
        [session.id],
      );
    const log: SessionLogEntry[] = rows.map((row) => ({
      seq: Number(row.seq),
      kind: row.kind,
      payload: row.payload,
      occurredAt: new Date(row.occurredAt),
    }));
    const fold = foldSessionLog(log);
    await queryRunner.query(
      `UPDATE work_session SET "lastActivityAt" = $2, "lastActivitySeq" = $3
        WHERE "id" = $1
          AND ("lastActivityAt" IS DISTINCT FROM $2 OR "lastActivitySeq" IS DISTINCT FROM $3)`,
      [session.id, fold.lastActivityAt, fold.lastActivitySeq],
    );
    const due = sessionIdleCheckAt(fold, UNATTENDED_AFTER_MINUTES);
    if (due === null || due.at <= now) return;
    await queryRunner.query(
      `INSERT INTO outbox_message
         (channel, topic, "eventName", "aggregateId", payload, reason, status, "availableAt")
       SELECT 'queue', 'session-idle-checks', 'check-session-idle', $1::text,
              jsonb_build_object('sessionId', $1::uuid, 'organizationId', $2::uuid, 'activitySeq', $3::int),
              'backfill idle check for open session ' || $1::text || ' at activity #' || $3::text,
              'pending', $4
        WHERE NOT EXISTS (
          SELECT 1 FROM outbox_message m
           WHERE m."topic" = 'session-idle-checks'
             AND m."aggregateId" = $1::text
             AND m."status" = 'pending'
             AND m."payload"->>'activitySeq' = $3::text
             AND m."availableAt" <= $4
        )`,
      [session.id, session.organizationId, due.activitySeq, due.at],
    );
  }
}
