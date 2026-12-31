import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { HostId, OrganizationId, ProjectId, UserId } from '@oppenheimer/shared';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/**
 * A project: a saved scope a person creates — the repositories its sessions
 * usually work on and the defaults a new session is offered. Each workspace
 * also has one Unassigned project, where a session that names none is listed.
 *
 * `UQ_project_organization_slug` keeps a project's slug unique in its workspace
 * for ever: a slug is the project's stable handle and is never reissued, so an
 * archived project keeps it.
 */
@Entity('project')
@Index(['organizationId'])
@Index('IDX_project_default_host', ['defaultHostId'])
@Index('UQ_project_organization_unassigned', ['organizationId'], {
  unique: true,
  where: '"isUnassigned"',
})
@Unique('UQ_project_organization_slug', ['organizationId', 'slug'])
export class ProjectOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: ProjectId;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'varchar' })
  name!: string;

  /** Lower-case kebab, derived from the name once and never changed or reissued. */
  @Column({ type: 'varchar' })
  slug!: string;

  /**
   * When the project was retired. Archiving refuses while sessions nobody has
   * closed are listed in it; the listing leaves archived rows out.
   */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  archivedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  createdByUserId!: UserId | null;

  @Column({ type: 'uuid', nullable: true })
  defaultHostId!: HostId | null;

  @Column({ type: 'varchar', nullable: true })
  defaultAgent!: string | null;

  /**
   * The workspace's Unassigned project: where a session lands when it names
   * none. One per workspace; it cannot be renamed or archived.
   */
  @Column({ type: 'boolean', default: false })
  isUnassigned!: boolean;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
