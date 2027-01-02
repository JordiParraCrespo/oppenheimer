import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';
import {
  PULL_REQUEST_CHECK_STATES,
  PULL_REQUEST_LANES,
  PULL_REQUEST_MERGE_BLOCKERS,
} from '@oppenheimer/shared';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/**
 * One open pull request of a repository the workspace watches, as GitHub last
 * answered for it (`1797717234717-StorePullRequests`, whose header holds the
 * design). A closed one is a tombstone (`closedAt`) until the next reconcile;
 * every read filters it out.
 */
@Entity('pull_request')
@Unique('UQ_pull_request', ['organizationId', 'githubRepoId', 'number'])
@Index('IDX_pull_request_head', ['githubRepoId', 'headSha'])
@Index('IDX_pull_request_installation', ['organizationId', 'installationId'], {
  where: '"installationId" IS NOT NULL',
})
@Check('CHK_pull_request_number', 'number > 0')
@Check(
  'CHK_pull_request_text',
  `char_length(repository) > 0 AND char_length("authorLogin") > 0 AND char_length("headRef") > 0 AND char_length("headSha") > 0`,
)
@Check('CHK_pull_request_size', 'additions >= 0 AND deletions >= 0')
@Check('CHK_pull_request_lane', `lane IN (${sqlList(PULL_REQUEST_LANES)})`)
@Check('CHK_pull_request_lane_reason', `jsonb_typeof("laneReason") = 'object'`)
@Check('CHK_pull_request_checks', `checks IN (${sqlList(PULL_REQUEST_CHECK_STATES)})`)
@Check('CHK_pull_request_blocker', `blocker IN (${sqlList(PULL_REQUEST_MERGE_BLOCKERS)})`)
@Check('CHK_pull_request_gaps', `jsonb_typeof(gaps) = 'array'`)
export class PullRequestOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  /** Null for a repository read through a person's own tokens. */
  @Column({ type: 'uuid', nullable: true })
  installationId!: string | null;

  /** GitHub's own id. A bigint, which the driver exchanges as a string. */
  @Column({ type: 'bigint' })
  githubRepoId!: string;

  @Column({ type: 'varchar', length: 200 })
  repository!: string;

  @Column({ type: 'integer' })
  number!: number;

  @Column({ type: 'text' })
  title!: string;

  @Column({ type: 'varchar', length: 100 })
  authorLogin!: string;

  /** `text`: git bounds a branch name by nothing a column should, and one too long would fail its whole batch. */
  @Column({ type: 'text' })
  headRef!: string;

  @Column({ type: 'varchar', length: 64 })
  headSha!: string;

  @Column({ type: 'boolean', default: false })
  draft!: boolean;

  @Column({ type: 'varchar', length: 100, array: true, default: () => "'{}'" })
  requestedReviewers!: string[];

  @Column({ type: 'varchar', length: 8 })
  lane!: string;

  @Column({ type: 'jsonb' })
  laneReason!: Record<string, unknown>;

  @Column({ type: 'integer', default: 0 })
  additions!: number;

  @Column({ type: 'integer', default: 0 })
  deletions!: number;

  @Column({ type: 'varchar', length: 16 })
  checks!: string;

  @Column({ type: 'varchar', length: 24, nullable: true })
  blocker!: string | null;

  @Column({ type: 'boolean', default: true })
  mergeable!: boolean;

  /** What GitHub did not give on the read that wrote the row: `[{ what, refusal }]`. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  gaps!: { what: string; refusal: string }[];

  @Column({ type: 'varchar', length: 500 })
  htmlUrl!: string;

  /** When it was opened on GitHub: what the wait counts from. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE })
  openedAt!: Date;

  /** GitHub's `updated_at` on the answer that wrote the row; no older answer overwrites it. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE })
  githubUpdatedAt!: Date;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  closedAt!: Date | null;

  /** When GitHub last listed or answered for it. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, default: () => 'now()' })
  syncedAt!: Date;

  /** When GitHub last answered for it, its parts read: whole only when `gaps` holds no "not now"; what a walk reads again. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, default: () => 'now()' })
  readAt!: Date;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
