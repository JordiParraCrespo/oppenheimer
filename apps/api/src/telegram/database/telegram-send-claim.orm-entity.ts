import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { OrganizationId } from '@oppenheimer/shared';
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A bot's send on its way to the host, counted beside the messages that went
 * so that sends made at once cannot pass the day's limit together
 * (`1798455065225-CountTelegramSendsUnderWay`).
 */
@Entity('telegram_send_claim')
@Index('IDX_telegram_send_claim_account', ['organizationId', 'accountId', 'createdAt'])
export class TelegramSendClaimOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  accountId!: string;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;
}
