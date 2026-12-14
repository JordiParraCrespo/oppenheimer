import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import { Check, Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * The model a workspace's titles and briefs run on
 * (`1795955169667-AddUtilityModelSettings`): one row per workspace, both
 * choices nullable, null being automatic.
 */
@Entity('utility_model_settings')
@Check(
  'CHK_utility_model_settings_provider',
  `"provider" IN ('anthropic', 'glm', 'openai', 'chatgpt', 'xai', 'gemini', 'deepseek', 'off')`,
)
export class UtilityModelSettingsOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'varchar', length: 16, nullable: true })
  provider!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  model!: string | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
