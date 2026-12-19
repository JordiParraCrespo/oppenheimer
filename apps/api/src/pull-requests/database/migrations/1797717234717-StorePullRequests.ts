import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The open pull requests of the repositories a workspace watches, stored, so
 * the queue is paged, filtered and searched in SQL instead of read whole from
 * GitHub on every request (the 2026-12-19 decision in `product/decisions.md`).
 * GitHub stays the source: a row is what the last read of it said, written by
 * a reconciling sync of the repository and by the refresh a webhook asks for.
 *
 * `pull_request`, one row per pull request per workspace:
 *
 * - **Per workspace, not shared.** Two workspaces watching one repository
 *   each hold a row, read with their own credential (an installation of
 *   theirs, or a person's own token). A shared row would have to be read with
 *   somebody's credential and shown to another workspace; workspaces are
 *   personal, so the copy costs little, and tenancy is the
 *   `"organizationId"` every read leads with.
 * - **What the queue draws and sorts by, decided when written.** The lane and
 *   its reason, the blocker, the checks state and the gaps GitHub left are the
 *   policies' answers over the files, reviews and checks read with it; whose
 *   it is (mine, review requested, watching) depends on who reads, so the
 *   author, the branch and the requested reviewers are kept and the scope is
 *   computed in the query.
 * - **`"closedAt"`: a closed pull request is kept as a tombstone** until the
 *   repository's next reconcile no longer lists it. Webhooks arrive out of
 *   order and the listing a sync reads is cached for half a minute, so a row
 *   deleted on `closed` could be written back by a read that began before it.
 *   Every write is guarded by GitHub's own `updated_at`
 *   (`"githubUpdatedAt"`): an older answer never overwrites a newer one, a
 *   closed row included. Every read filters `"closedAt" IS NULL`.
 * - **`"syncedAt"`**: when GitHub last listed or answered for the row. A
 *   walk removes the rows of its repository it did not list and that were
 *   not written since it began, so a pull request a webhook brought in
 *   mid-read stays.
 * - **`"readAt"`**: when GitHub last answered for the row whole, its parts
 *   read. A walk reads again every row it has not read since it began:
 *   GitHub moves no `updated_at` when checks finish or mergeability is
 *   computed, so a version match alone would keep a stale blocker for good.
 * - **`"installationId"`** is how the workspace reaches the repository, null
 *   for one read through a person's own tokens; disconnecting the
 *   installation takes its rows (`FK_pull_request_installation`, composite so
 *   a row cannot point into another workspace's installation).
 *
 * `pull_request_repository_sync`, one row per watched repository per
 * workspace: whether and when GitHub last answered for the repository whole
 * (`"syncedAt"`, null until it has, which the queue reports as syncing, never
 * as empty), the refusal it gave last (`"refusal"`), and when the reconcile
 * is next due (`"dueAt"`, which the tick claims by). A reconcile walks
 * every open pull request, oldest first, a stretch a pass; a walk that takes
 * more than one pass resumes its listing at `"walkCursor"`, keeps what it
 * listed and has yet to read in `"walkPending"` (read on later passes
 * without listing it again), and sweeps, once it has listed and read them
 * all, only what nothing listed or wrote since `"walkStartedAt"`. The row is
 * made when someone in the workspace watches the repository and removed with
 * the pull requests when nobody does; the watches that exist when this runs
 * get theirs here, due now.
 *
 * Access patterns and the index that serves each:
 *   Q1 a page of the queue: the workspace's open rows of the watched
 *      repositories, ordered by lane then longest wait (a workspace's open
 *      pull requests are hundreds, sorted in memory)  → UQ_pull_request prefix
 *   Q2 the counts per scope and lane of the same rows   → UQ_pull_request prefix
 *   Q3 one pull request written, closed or refreshed     → UQ_pull_request
 *   Q4 a repository reconciled or dropped                → UQ_pull_request prefix
 *   Q5 the rows a commit status names, in every workspace → IDX_pull_request_head
 *   Q6 the installation's rows when it goes               → IDX_pull_request_installation
 *   S1 the queue's freshness for its repositories         → PK_pull_request_repository_sync
 *   S2 the tick's due repositories, oldest due first      → IDX_pull_request_repository_sync_due
 *   S3 the workspaces watching a repository (a webhook)   → IDX_pull_request_repository_sync_repo
 *
 * Search (`q`) is `ILIKE` over the title, branch, repository and author of one
 * workspace's open rows, after Q1's narrowing: no trigram index until a
 * workspace holds thousands of open pull requests.
 *
 * Bounded: the rows are the open pull requests of watched repositories, and a
 * tombstone lives one walk.
 */
export class StorePullRequests1797717234717 implements MigrationInterface {
  name = 'StorePullRequests1797717234717';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE pull_request (
        id uuid NOT NULL DEFAULT gen_random_uuid(),
        "organizationId" uuid NOT NULL,
        "installationId" uuid,
        "githubRepoId" bigint NOT NULL,
        repository varchar(200) NOT NULL,
        number integer NOT NULL,
        title text NOT NULL,
        "authorLogin" varchar(100) NOT NULL,
        "headRef" text NOT NULL,
        "headSha" varchar(64) NOT NULL,
        draft boolean NOT NULL DEFAULT false,
        "requestedReviewers" varchar(100)[] NOT NULL DEFAULT '{}',
        lane varchar(8) NOT NULL,
        "laneReason" jsonb NOT NULL,
        additions integer NOT NULL DEFAULT 0,
        deletions integer NOT NULL DEFAULT 0,
        checks varchar(16) NOT NULL,
        blocker varchar(24),
        mergeable boolean NOT NULL DEFAULT true,
        gaps jsonb NOT NULL DEFAULT '[]',
        "htmlUrl" varchar(500) NOT NULL,
        "openedAt" timestamptz NOT NULL,
        "githubUpdatedAt" timestamptz NOT NULL,
        "closedAt" timestamptz,
        "syncedAt" timestamptz NOT NULL DEFAULT now(),
        "readAt" timestamptz NOT NULL DEFAULT now(),
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pull_request" PRIMARY KEY (id),
        CONSTRAINT "UQ_pull_request" UNIQUE ("organizationId", "githubRepoId", number),
        CONSTRAINT "CHK_pull_request_number" CHECK (number > 0),
        CONSTRAINT "CHK_pull_request_text" CHECK (char_length(repository) > 0 AND char_length("authorLogin") > 0 AND char_length("headRef") > 0 AND char_length("headSha") > 0),
        CONSTRAINT "CHK_pull_request_size" CHECK (additions >= 0 AND deletions >= 0),
        CONSTRAINT "CHK_pull_request_lane" CHECK (lane IN ('deep', 'medium', 'quick')),
        CONSTRAINT "CHK_pull_request_lane_reason" CHECK (jsonb_typeof("laneReason") = 'object'),
        CONSTRAINT "CHK_pull_request_checks" CHECK (checks IN ('passing', 'failing', 'running', 'none', 'unavailable')),
        CONSTRAINT "CHK_pull_request_blocker" CHECK (blocker IN ('draft', 'conflicts', 'checks_failing', 'checks_running', 'checks_unavailable', 'changes_requested', 'behind', 'approval_required')),
        CONSTRAINT "CHK_pull_request_gaps" CHECK (jsonb_typeof(gaps) = 'array')
      )
    `);
    await queryRunner.query(
      `ALTER TABLE pull_request ADD CONSTRAINT "FK_pull_request_organization" FOREIGN KEY ("organizationId") REFERENCES organization(id) ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE pull_request ADD CONSTRAINT "FK_pull_request_installation" FOREIGN KEY ("organizationId", "installationId") REFERENCES github_installation("organizationId", id) ON DELETE CASCADE`,
    );
    // Q5: a commit status names a head commit, not a pull request.
    await queryRunner.query(
      `CREATE INDEX "IDX_pull_request_head" ON pull_request ("githubRepoId", "headSha")`,
    );
    // Q6: the composite foreign key's own index.
    await queryRunner.query(
      `CREATE INDEX "IDX_pull_request_installation" ON pull_request ("organizationId", "installationId") WHERE "installationId" IS NOT NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE pull_request_repository_sync (
        "organizationId" uuid NOT NULL,
        "githubRepoId" bigint NOT NULL,
        "syncedAt" timestamptz,
        refusal varchar(16),
        "dueAt" timestamptz NOT NULL DEFAULT now(),
        "walkCursor" varchar(500),
        "walkStartedAt" timestamptz,
        "walkPending" jsonb NOT NULL DEFAULT '[]',
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pull_request_repository_sync" PRIMARY KEY ("organizationId", "githubRepoId"),
        CONSTRAINT "CHK_pull_request_repository_sync_refusal" CHECK (refusal IN ('forbidden', 'not_found', 'rate_limited', 'failed')),
        CONSTRAINT "CHK_pull_request_repository_sync_pending" CHECK (jsonb_typeof("walkPending") = 'array')
      )
    `);
    await queryRunner.query(
      `ALTER TABLE pull_request_repository_sync ADD CONSTRAINT "FK_pull_request_repository_sync_organization" FOREIGN KEY ("organizationId") REFERENCES organization(id) ON DELETE CASCADE`,
    );
    // S2
    await queryRunner.query(
      `CREATE INDEX "IDX_pull_request_repository_sync_due" ON pull_request_repository_sync ("dueAt")`,
    );
    // S3
    await queryRunner.query(
      `CREATE INDEX "IDX_pull_request_repository_sync_repo" ON pull_request_repository_sync ("githubRepoId")`,
    );
    await queryRunner.query(`
      INSERT INTO pull_request_repository_sync ("organizationId", "githubRepoId")
      SELECT DISTINCT "organizationId", "githubRepoId" FROM watched_repository
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE pull_request_repository_sync`);
    await queryRunner.query(`DROP TABLE pull_request`);
  }
}
