import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import {
  ATTENTION_IDLE_SECONDS,
  type Locale,
  type TableDensity,
  type Theme,
  type UserId,
} from '@oppenheimer/shared';
import { Check, Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** The primary key is the user's id: one settings row per user, no surrogate. */
@Entity('user_settings')
@Check(
  'CHK_user_settings_attention_idle',
  `"attentionIdleSeconds" BETWEEN ${ATTENTION_IDLE_SECONDS.min} AND ${ATTENTION_IDLE_SECONDS.max}`,
)
export class UserSettingsOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  userId!: UserId;

  @Column({ type: 'varchar', default: 'system' })
  theme!: Theme;

  @Column({ type: 'varchar', default: 'en' })
  locale!: Locale;

  @Column({ type: 'varchar', default: 'comfortable' })
  density!: TableDensity;

  @Column({ type: 'boolean', default: true })
  weeklyDigest!: boolean;

  @Column({ type: 'boolean', default: false })
  productUpdates!: boolean;

  /** "Show sessions in the Claude app": the account's hosts start Claude Code with Remote Control. */
  @Column({ type: 'boolean', default: false })
  claudeRemoteControl!: boolean;

  /** Seconds without input after which the console stops counting attended time. */
  @Column({ type: 'integer', default: 60 })
  attentionIdleSeconds!: number;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
