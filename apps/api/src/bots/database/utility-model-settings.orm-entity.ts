import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import {
  type OrganizationId,
  UTILITY_MODEL_CHOICES,
  UTILITY_MODEL_ID_MAX,
} from '@oppenheimer/shared';
import { Check, Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * The model a workspace's session titles run on
 * (`1795955169667-AddUtilityModelSettings`): one row per workspace, both
 * choices nullable, null being automatic.
 */
@Entity('utility_model_settings')
@Check('CHK_utility_model_settings_provider', `"provider" IN (${sqlList(UTILITY_MODEL_CHOICES)})`)
export class UtilityModelSettingsOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'varchar', length: 16, nullable: true })
  provider!: string | null;

  @Column({ type: 'varchar', length: UTILITY_MODEL_ID_MAX, nullable: true })
  model!: string | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
