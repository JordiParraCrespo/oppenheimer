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

const PK = 'PK_bot_tool_usage';

/**
 * The bots' ledger of tool calls: calls and errors per bot, UTC hour and tool,
 * the tool named bare. See `1796627850050-AddBotLedger`.
 */
@Entity('bot_tool_usage')
@Index('IDX_bot_tool_usage_hour', ['organizationId', 'hourStart'])
@Check('CHK_bot_tool_usage_tool', `char_length("tool") > 0`)
@Check('CHK_bot_tool_usage_counts', `"calls" >= 0 AND "errors" >= 0 AND "errors" <= "calls"`)
@Check(
  'CHK_bot_tool_usage_hour',
  `date_trunc('hour', "hourStart" AT TIME ZONE 'UTC') = "hourStart" AT TIME ZONE 'UTC'`,
)
export class BotToolUsageOrmEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: PK })
  organizationId!: OrganizationId;

  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: PK })
  botId!: BotId;

  @PrimaryColumn({ type: TIMESTAMP_COLUMN_TYPE, primaryKeyConstraintName: PK })
  hourStart!: Date;

  @PrimaryColumn({ type: 'varchar', length: 128, primaryKeyConstraintName: PK })
  tool!: string;

  @Column({ type: 'integer', default: 0 })
  calls!: number;

  @Column({ type: 'integer', default: 0 })
  errors!: number;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
