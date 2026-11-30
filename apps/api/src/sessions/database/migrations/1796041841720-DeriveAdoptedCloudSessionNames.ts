import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A Claude Code cloud session the browser extension adopted is named after its
 * claude.ai title, and that name was recorded as a person's (`nameSource`
 * `user`), which no derived name may replace: the session kept the title it
 * had when it was first seen, however far its conversation went. It is a
 * model's title from elsewhere, so adoption now records it as `model`, and the
 * namer renames it from the conversation like any derived name.
 *
 * This moves the sessions adopted before that to `model` too: a cloud session
 * whose log says it was adopted (`session.requested` with `adopted: true`) and
 * that has no `session.named` entry, so nobody has renamed it here. A session
 * the person renamed keeps their name. Data only, one statement; no column or
 * index changes.
 *
 * `down` moves the same set back to `user`.
 */
export class DeriveAdoptedCloudSessionNames1796041841720 implements MigrationInterface {
  name = 'DeriveAdoptedCloudSessionNames1796041841720';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(adoptedAndUnrenamed(`'user'`, `'model'`));
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(adoptedAndUnrenamed(`'model'`, `'user'`));
  }
}

function adoptedAndUnrenamed(from: string, to: string): string {
  return `UPDATE "work_session" session
     SET "nameSource" = ${to}
   WHERE session."place" = 'cloud'
     AND session."nameSource" = ${from}
     AND EXISTS (
       SELECT 1 FROM "work_session_event" event
        WHERE event."sessionId" = session."id"
          AND event."kind" = 'session.requested'
          AND event."payload" ->> 'adopted' = 'true'
     )
     AND NOT EXISTS (
       SELECT 1 FROM "work_session_event" event
        WHERE event."sessionId" = session."id"
          AND event."kind" = 'session.named'
     )`;
}
