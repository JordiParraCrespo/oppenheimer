import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

/**
 * One repository a person watches in one workspace. A row is a watch and its
 * absence is not: unwatching deletes the row, and the unique key is the
 * identity.
 */
@Entity('watched_repository')
// `NULLS NOT DISTINCT` in the migration, which TypeORM's `@Unique` cannot say:
// one watch per token repository too.
@Unique('UQ_watched_repository', ['organizationId', 'userId', 'installationId', 'githubRepoId'])
export class WatchedRepositoryOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  userId!: UserId;

  /** Null for a repository read through the person's own tokens, whichever one reads it. */
  @Column({ type: 'uuid', nullable: true })
  installationId!: string | null;

  /** GitHub's own id. A bigint, which the driver exchanges as a string. */
  @Column({ type: 'bigint' })
  githubRepoId!: string;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;
}
