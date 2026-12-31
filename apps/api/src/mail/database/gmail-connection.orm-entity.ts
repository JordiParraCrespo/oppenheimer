import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { GMAIL_LABEL_MAX } from '@oppenheimer/shared';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { GmailWatchCheckOrmEntity } from './gmail-watch-check.orm-entity';

/**
 * A person's Gmail grant, one per Google
 * account, up to five per person per workspace, keyed by Google's `sub`. The
 * refresh token is sealed with AES-256-GCM under `MAIL_TOKEN_KEY`; access
 * tokens are minted per call and never stored, and no mail is kept.
 */
@Entity('gmail_connection')
@Index('UQ_gmail_connection_user_account', ['organizationId', 'userId', 'googleSubject'], {
  unique: true,
})
@Index('IDX_gmail_connection_user', ['userId'])
@Index('UQ_gmail_connection_organization_id', ['organizationId', 'id'], { unique: true })
@Check('CHK_gmail_connection_status', `"status" IN ('active', 'revoked')`)
export class GmailConnectionOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  userId!: UserId;

  @Column({ type: 'varchar', length: 255 })
  googleSubject!: string;

  @Column({ type: 'varchar', length: 320 })
  accountEmail!: string;

  @Column({ type: 'varchar', length: GMAIL_LABEL_MAX })
  label!: string;

  @Column({ type: 'bytea' })
  refreshTokenSealed!: Buffer;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  scopes!: string[];

  @Column({ type: 'varchar', length: 16, default: 'active' })
  status!: 'active' | 'revoked';

  /** When Google dropped the grant; null while active (`AddGmailDisconnectedAt`). */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  disconnectedAt!: Date | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  historyId!: string | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;

  /** Its `gmail_watch_check`, when a read joins it (`leftJoinAndMapOne`); not a column. */
  watchCheck?: GmailWatchCheckOrmEntity | null;
}
