import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { OrganizationId, SessionId, UserId } from '@oppenheimer/shared';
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
 * One hour of one drawing of a session's pane in a person's console: how long
 * the tab was visible, and how long they were at it. Running totals the
 * console resends; the write keeps the greater.
 */
@Entity('session_attention')
@Index('IDX_session_attention_hour', ['organizationId', 'hourStart'])
@Index('IDX_session_attention_session', ['organizationId', 'sessionId'])
@Index('IDX_session_attention_user', ['userId'])
@Check(
  'CHK_session_attention_seconds',
  `"openSeconds" BETWEEN 0 AND 3600 AND "attendedSeconds" BETWEEN 0 AND "openSeconds"`,
)
@Check('CHK_session_attention_hour', `date_trunc('hour', "hourStart") = "hourStart"`)
export class SessionAttentionOrmEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_session_attention' })
  spanId!: string;

  @PrimaryColumn({ type: TIMESTAMP_COLUMN_TYPE, primaryKeyConstraintName: 'PK_session_attention' })
  hourStart!: Date;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  userId!: UserId;

  @Column({ type: 'uuid' })
  sessionId!: SessionId;

  @Column({ type: 'integer', default: 0 })
  openSeconds!: number;

  @Column({ type: 'integer', default: 0 })
  attendedSeconds!: number;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
