import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { Locale, TableDensity, Theme } from '@oppenheimer/shared';
import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** The primary key is the user's id: one settings row per user, no surrogate. */
@Entity('user_settings')
export class UserSettingsOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  userId!: string;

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

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
