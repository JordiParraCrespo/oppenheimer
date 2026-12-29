import type { MigrationInterface, QueryRunner } from 'typeorm';
import { sessionIdleCheckAt } from '../../domain/activity/session-unattended.policy';
import { foldSessionLog, type SessionLogEntry } from '../../domain/session-state.policy';

/** The default threshold, where a check is first due. */
const UNATTENDED_AFTER_MINUTES = 10;
/** The highest threshold a deployment can set (`sessions.config.ts`): a session quiet longer is past any. */
const UNATTENDED_AFTER_MINUTES_MAX = 1_440;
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
 * Then, for each session the replay finds eligible, it stages the idle check
 * `sessionIdleCheckAt` names, at the default threshold or now if that has
 * passed, unless one for the same activity is already pending and due no
 * later. The check re-reads the deployment's threshold and reschedules, so a
 * deployment set above ten minutes is served too; a check staged under the old
 * 30-minute threshold is due later, so it gets the earlier one beside it. Only
 * a session quiet longer than the highest threshold a deployment can set needs
 * no job: it is past any, and the reminder is computed on every read.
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
    if (due === null) return;
    const pastAny =
      due.at.getTime() + (UNATTENDED_AFTER_MINUTES_MAX - UNATTENDED_AFTER_MINUTES) * 60_000;
    if (pastAny <= now.getTime()) return;
    const at = due.at > now ? due.at : now;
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
      [session.id, session.organizationId, due.activitySeq, at],
    );
  }
}
