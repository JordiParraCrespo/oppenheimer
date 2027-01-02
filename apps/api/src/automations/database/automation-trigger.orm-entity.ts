import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { AutomationId, OrganizationId } from '@oppenheimer/shared';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('automation_trigger')
@Index('IDX_automation_trigger_automation', ['automationId', 'organizationId', 'position'])
@Index('IDX_automation_trigger_match', ['organizationId', 'source', 'eventType'])
// What a child carrying the workspace references, so it cannot point into another one.
@Index('UQ_automation_trigger_organization_id', ['organizationId', 'id'], { unique: true })
@Index('IDX_automation_trigger_due', ['nextFireAt'], { where: '"nextFireAt" IS NOT NULL' })
export class AutomationTriggerOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  automationId!: AutomationId;

  @Column({ type: 'smallint', default: 0 })
  position!: number;

  @Column({ type: 'varchar', length: 32 })
  source!: string;

  @Column({ type: 'varchar', length: 64 })
  eventType!: string;

  @Column({ type: 'jsonb' })
  config!: Record<string, unknown>;

  @Column({ type: 'varchar', length: 64, nullable: true })
  timezone!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  nextFireAt!: Date | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
