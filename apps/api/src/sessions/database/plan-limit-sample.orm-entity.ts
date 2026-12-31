import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { HostId, OrganizationId } from '@oppenheimer/shared';
import { PLAN_LIMIT_WINDOWS } from '@oppenheimer/shared/protocol';
import { Check, Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * One reading of a plan window on a host for an agent. Append-only. See
 * `1796383042640-AddSessionMeter` for why it is shaped this way.
 */
@Entity('plan_limit_sample')
@Index('IDX_plan_limit_sample_organization', ['organizationId', 'observedAt'])
@Check('CHK_plan_limit_sample_window', `"window" IN (${sqlList(PLAN_LIMIT_WINDOWS)})`)
@Check('CHK_plan_limit_sample_percent', `"usedPercent" >= 0 AND "usedPercent" <= 100`)
export class PlanLimitSampleOrmEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_plan_limit_sample' })
  hostId!: HostId;

  @PrimaryColumn({ type: 'varchar', length: 32, primaryKeyConstraintName: 'PK_plan_limit_sample' })
  agent!: string;

  @PrimaryColumn({ type: 'varchar', length: 16, primaryKeyConstraintName: 'PK_plan_limit_sample' })
  window!: string;

  @PrimaryColumn({ type: TIMESTAMP_COLUMN_TYPE, primaryKeyConstraintName: 'PK_plan_limit_sample' })
  observedAt!: Date;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  /** `numeric` comes back from the driver as a string. */
  @Column({ type: 'numeric', precision: 5, scale: 2 })
  usedPercent!: string;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  resetsAt!: Date | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;
}
