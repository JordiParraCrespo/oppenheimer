import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import { GITHUB_REFUSALS, type OrganizationId } from '@oppenheimer/shared';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { PendingPull } from '../domain/pull-request-sync.policy';

/**
 * Where a watched repository's stored pull requests stand against GitHub, in
 * one workspace (`1797717234717-StorePullRequests`): when GitHub last
 * answered for them whole, what it refused last, when the reconcile is next
 * due, and where a walk over the open pull requests stands.
 */
@Entity('pull_request_repository_sync')
@Index('IDX_pull_request_repository_sync_due', ['dueAt'])
@Index('IDX_pull_request_repository_sync_repo', ['githubRepoId'])
@Check('CHK_pull_request_repository_sync_pending', `jsonb_typeof("walkPending") = 'array'`)
@Check('CHK_pull_request_repository_sync_refusal', `refusal IN (${sqlList(GITHUB_REFUSALS)})`)
export class PullRequestRepositorySyncOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  organizationId!: OrganizationId;

  /** GitHub's own id. A bigint, which the driver exchanges as a string. */
  @PrimaryColumn({ type: 'bigint' })
  githubRepoId!: string;

  /** Null until GitHub has answered for the repository whole: the queue says it is syncing. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  syncedAt!: Date | null;

  /** What GitHub refused on the last reconcile; null when it answered. */
  @Column({ type: 'varchar', length: 16, nullable: true })
  refusal!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, default: () => 'now()' })
  dueAt!: Date;

  /** Where a walk over the open pull requests resumes; null when none is under way. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  walkCursor!: string | null;

  /** When the walk under way began: what its sweep removes is older than this. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  walkStartedAt!: Date | null;

  /** What the walk listed and has yet to read whole, or the last walk gave up on, with each one's listed `updated_at`. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  walkPending!: PendingPull[];

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
