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
 * A session's calls to one tool for one transcript file and hour, as a running
 * total. See `1796383042640-AddSessionMeter` for why it is shaped this way,
 * and `1798066199278-AddSessionMeterCounting` for `counting`.
 */
@Entity('session_tool_usage')
@Index('IDX_session_tool_usage_hour', ['organizationId', 'hourStart'])
@Check(
  'CHK_session_tool_usage_counts',
  `"calls" >= 0 AND ("errors" IS NULL OR ("errors" >= 0 AND "errors" <= "calls"))`,
)
@Check('CHK_session_tool_usage_hour', `date_trunc('hour', "hourStart") = "hourStart"`)
@Check('CHK_session_tool_usage_names', `char_length("source") > 0 AND char_length("tool") > 0`)
export class SessionToolUsageOrmEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_session_tool_usage' })
  organizationId!: OrganizationId;

  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_session_tool_usage' })
  sessionId!: SessionId;

  @PrimaryColumn({
    type: 'varchar',
    length: 128,
    primaryKeyConstraintName: 'PK_session_tool_usage',
  })
  source!: string;

  @PrimaryColumn({ type: TIMESTAMP_COLUMN_TYPE, primaryKeyConstraintName: 'PK_session_tool_usage' })
  hourStart!: Date;

  /** As the agent names it; an MCP tool keeps `mcp__server__tool`. */
  @PrimaryColumn({
    type: 'varchar',
    length: 128,
    primaryKeyConstraintName: 'PK_session_tool_usage',
  })
  tool!: string;

  @Column({ type: 'integer', default: 0 })
  calls!: number;

  /** Null where the agent does not say which calls failed. */
  @Column({ type: 'integer', nullable: true })
  errors!: number | null;

  /** The way the runner counted it; a higher one replaces the row. */
  @Column({ type: 'smallint', default: 1 })
  counting!: number;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
