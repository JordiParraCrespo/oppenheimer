import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { OrganizationId, SessionId } from '@oppenheimer/shared';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * A session's tokens for one transcript file, hour and model, as a running
 * total. See `1796383042640-AddSessionMeter` for why it is shaped this way,
 * and `1798066199278-AddSessionMeterCounting` for `counting`.
 */
@Entity('session_token_usage')
@Index('IDX_session_token_usage_hour', ['organizationId', 'hourStart'])
@Check(
  'CHK_session_token_usage_counts',
  `"messages" >= 0 AND "inputTokens" >= 0 AND "outputTokens" >= 0 AND "cacheReadTokens" >= 0 AND "cacheWriteTokens" >= 0`,
)
@Check('CHK_session_token_usage_hour', `date_trunc('hour', "hourStart") = "hourStart"`)
@Check('CHK_session_token_usage_names', `char_length("source") > 0 AND char_length("model") > 0`)
export class SessionTokenUsageOrmEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_session_token_usage' })
  organizationId!: OrganizationId;

  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_session_token_usage' })
  sessionId!: SessionId;

  /** The transcript file: a conversation, or a subagent's own file. */
  @PrimaryColumn({
    type: 'varchar',
    length: 128,
    primaryKeyConstraintName: 'PK_session_token_usage',
  })
  source!: string;

  @PrimaryColumn({
    type: TIMESTAMP_COLUMN_TYPE,
    primaryKeyConstraintName: 'PK_session_token_usage',
  })
  hourStart!: Date;

  @PrimaryColumn({
    type: 'varchar',
    length: 64,
    primaryKeyConstraintName: 'PK_session_token_usage',
  })
  model!: string;

  @Column({ type: 'integer', default: 0 })
  messages!: number;

  /** `bigint` comes back from the driver as a string. */
  @Column({ type: 'bigint', default: 0 })
  inputTokens!: string;

  @Column({ type: 'bigint', default: 0 })
  outputTokens!: string;

  @Column({ type: 'bigint', default: 0 })
  cacheReadTokens!: string;

  @Column({ type: 'bigint', default: 0 })
  cacheWriteTokens!: string;

  /** The way the runner counted it; a higher one replaces the row. */
  @Column({ type: 'smallint', default: 1 })
  counting!: number;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
