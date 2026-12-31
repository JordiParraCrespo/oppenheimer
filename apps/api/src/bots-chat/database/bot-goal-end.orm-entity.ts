import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import { BOT_GOAL_ENDINGS, type BotId, type OrganizationId } from '@oppenheimer/shared';
import { Check, Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * How one goal of a bot ended, keyed by the goal's id: the goal's own row is
 * deleted as it ends. Append-only. See `1796627850050-AddBotLedger`.
 */
@Entity('bot_goal_end')
@Index('IDX_bot_goal_end_bot', ['organizationId', 'botId', 'endedAt'])
@Index('IDX_bot_goal_end_ended', ['organizationId', 'endedAt'])
@Check('CHK_bot_goal_end_ending', `"ending" IN (${sqlList(BOT_GOAL_ENDINGS)})`)
@Check('CHK_bot_goal_end_counts', `"continuations" >= 0 AND "tokensUsed" >= 0`)
export class BotGoalEndOrmEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_bot_goal_end' })
  goalId!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  botId!: BotId;

  @Column({ type: 'varchar', length: 16 })
  ending!: string;

  @Column({ type: 'integer', default: 0 })
  continuations!: number;

  @Column({ type: 'bigint', default: 0 })
  tokensUsed!: string;

  @Column({ type: TIMESTAMP_COLUMN_TYPE })
  startedAt!: Date;

  @Column({ type: TIMESTAMP_COLUMN_TYPE })
  endedAt!: Date;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;
}
