import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { AutomationId, HostId, OrganizationId, UserId } from '@oppenheimer/shared';
import { MODEL_ID_MAX } from '@oppenheimer/shared';
import { AUTOMATION_PLACES } from '@oppenheimer/shared/automations';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

/** What a run executes, immutable and numbered. Append-only. */
@Entity('automation_revision')
@Check('CHK_automation_revision_place', `"place" IN (${sqlList(AUTOMATION_PLACES)})`)
@Check(
  'CHK_automation_revision_place_host',
  `("hostId" IS NULL) = ("agent" IS NULL OR "place" = 'cursor')`,
)
@Unique('UQ_automation_revision_automation_number', ['automationId', 'number'])
@Unique('UQ_automation_revision_organization_id', ['organizationId', 'id'])
@Index('IDX_automation_revision_automation', ['organizationId', 'automationId'])
@Index('IDX_automation_revision_host', ['hostId'])
@Index('IDX_automation_revision_created_by', ['createdByUserId'], {
  where: '"createdByUserId" IS NOT NULL',
})
export class AutomationRevisionOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  automationId!: AutomationId;

  @Column({ type: 'integer' })
  number!: number;

  /**
   * Where a session automation's run starts its session (`AUTOMATION_PLACES`).
   * A bot routine's revision keeps the default and never reads it.
   */
  @Column({ type: 'varchar', length: 16, default: 'host' })
  place!: string;

  /** Null, with `agent`, for a bot routine's revision; null alone at a vendor (`cursor`). */
  @Column({ type: 'uuid', nullable: true })
  hostId!: HostId | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  agent!: string | null;

  @Column({ type: 'varchar', length: MODEL_ID_MAX, nullable: true })
  model!: string | null;

  @Column({ type: 'varchar', length: 8, default: 'auto' })
  permission!: string;

  @Column({ type: 'varchar', length: 16, nullable: true })
  effort!: string | null;

  @Column({ type: 'text' })
  prompt!: string;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  repositories!: unknown;

  @Column({ type: 'uuid', nullable: true })
  createdByUserId!: UserId | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;
}
