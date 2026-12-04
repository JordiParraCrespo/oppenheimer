import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * A person's mute on a session; the row's presence is the mute. See
 * `1796338235182-AddSessionMutes` for why it is shaped this way.
 */
@Entity('session_mute')
@Index('IDX_session_mute_session', ['organizationId', 'sessionId'])
export class SessionMuteOrmEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_session_mute' })
  userId!: string;

  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_session_mute' })
  sessionId!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  /** When it was muted. */
  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;
}
