import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { OrganizationId, SessionId, UserId } from '@oppenheimer/shared';
import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A person's mute on a session; the row's presence is the mute. See
 * `1796338235182-AddSessionMutes` for why it is shaped this way.
 */
@Entity('session_mute')
@Index('IDX_session_mute_session', ['organizationId', 'sessionId'])
export class SessionMuteOrmEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_session_mute' })
  userId!: UserId;

  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_session_mute' })
  sessionId!: SessionId;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  /** When it was muted. */
  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;
}
