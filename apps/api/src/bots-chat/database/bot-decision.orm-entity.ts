import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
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
 * How one card a bot put to its owner ended (an approval, a card of questions,
 * a form), keyed by the card's id with no foreign key to it, so it outlives a
 * cleared chat. See `1796627850050-AddBotLedger`.
 */
@Entity('bot_decision')
@Index('IDX_bot_decision_bot', ['organizationId', 'botId', 'decidedAt'])
@Index('IDX_bot_decision_decided', ['organizationId', 'decidedAt'])
@Check('CHK_bot_decision_tool', `char_length("tool") > 0`)
@Check(
  'CHK_bot_decision_outcome',
  `("kind" = 'approval' AND "outcome" IN ('approved', 'denied', 'expired', 'failed', 'cleared')) OR ("kind" = 'question' AND "outcome" IN ('answered', 'dismissed', 'expired', 'cleared')) OR ("kind" = 'form' AND "outcome" IN ('submitted', 'dismissed', 'expired', 'cleared'))`,
)
export class BotDecisionOrmEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_bot_decision' })
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  botId!: BotId;

  @Column({ type: 'varchar', length: 16 })
  kind!: string;

  /** The asking call's tool for an approval; `ask_user` or `ask_form` for the others. */
  @Column({ type: 'varchar', length: 128 })
  tool!: string;

  @Column({ type: 'varchar', length: 16 })
  outcome!: string;

  @Column({ type: TIMESTAMP_COLUMN_TYPE })
  askedAt!: Date;

  @Column({ type: TIMESTAMP_COLUMN_TYPE })
  decidedAt!: Date;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
