import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import {
  GMAIL_WATCH_FAILURES,
  type GmailWatchFailure,
  type OrganizationId,
} from '@oppenheimer/shared';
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
 * How the minute's poll last went for one watched account
 * (`1795941078430-AddGmailWatchChecks`): one row per connection, rewritten by
 * the poll, never a log of what arrived.
 */
@Entity('gmail_watch_check')
@Index('IDX_gmail_watch_check_organization_connection', ['organizationId', 'connectionId'])
@Check(
  'CHK_gmail_watch_check_failure',
  `failure IS NULL OR failure IN (${sqlList(GMAIL_WATCH_FAILURES)})`,
)
@Check('CHK_gmail_watch_check_failed', `(failure IS NULL) = ("failedAt" IS NULL)`)
export class GmailWatchCheckOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  connectionId!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  /** The last read of the mailbox that worked. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  checkedAt!: Date | null;

  /** The last read that did not; with `failure`, or neither. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  failedAt!: Date | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  failure!: GmailWatchFailure | null;

  /** The last time Gmail no longer kept the history the poll's mark pointed at. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  historyResetAt!: Date | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
