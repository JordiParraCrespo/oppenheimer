import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/** One item as the row keeps it; `at` is ISO 8601. */
export interface TrackedItemRecord {
  key: string;
  state: string;
  messageId: string;
  at: string;
}

/**
 * What one tracked mail watch has told: one row per trigger, keyed by it and
 * gone with it, the items it follows (bounded, read whole) and the history
 * mark it last read up to. No mail is kept: an item is an id, a state word
 * and the message id that said it.
 */
@Entity('mail_watch_state')
@Index('IDX_mail_watch_state_trigger', ['organizationId', 'triggerId'])
@Check('CHK_mail_watch_state_version', '"version" >= 1')
export class MailWatchStateOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  triggerId!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'varchar', length: 32, nullable: true })
  historyId!: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  items!: TrackedItemRecord[];

  @Column({ type: 'jsonb', nullable: true })
  pending!: { deliveryId: string; payload: Record<string, unknown> } | null;

  @Column({ type: 'integer', default: 1 })
  version!: number;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
