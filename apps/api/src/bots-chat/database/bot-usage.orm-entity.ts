import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import {
  BOT_LEDGER_ORIGINS,
  BOT_PROVIDERS,
  BOT_TURN_FAILURES,
  type BotId,
  MODEL_ID_MAX,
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

const PK = 'PK_bot_usage';

/**
 * The bots' ledger of spend: one bucket per bot, UTC hour, origin, status,
 * failure, provider and model, kept when the chat is cleared. `inputTokens`
 * is fresh input, the sessions' convention. See `1796627850050-AddBotLedger`.
 */
@Entity('bot_usage')
@Index('IDX_bot_usage_hour', ['organizationId', 'hourStart'])
@Check('CHK_bot_usage_origin', `"origin" IN (${sqlList(BOT_LEDGER_ORIGINS)})`)
@Check('CHK_bot_usage_status', `"status" IN ('completed', 'cancelled', 'failed')`)
@Check(
  'CHK_bot_usage_failure',
  `("status" = 'failed') = ("failure" <> '') AND ("failure" = '' OR "failure" IN (${sqlList(BOT_TURN_FAILURES)}))`,
)
@Check('CHK_bot_usage_provider', `"provider" IN (${sqlList(BOT_PROVIDERS)})`)
@Check('CHK_bot_usage_model', `char_length("model") > 0`)
@Check(
  'CHK_bot_usage_counts',
  `"turns" >= 0 AND "messages" >= 0 AND "activeMs" >= 0 AND "inputTokens" >= 0 AND "outputTokens" >= 0 AND "cacheReadTokens" >= 0 AND "cacheWriteTokens" >= 0`,
)
@Check(
  'CHK_bot_usage_hour',
  `date_trunc('hour', "hourStart" AT TIME ZONE 'UTC') = "hourStart" AT TIME ZONE 'UTC'`,
)
export class BotUsageOrmEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: PK })
  organizationId!: OrganizationId;

  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: PK })
  botId!: BotId;

  @PrimaryColumn({ type: TIMESTAMP_COLUMN_TYPE, primaryKeyConstraintName: PK })
  hourStart!: Date;

  /** The turn's origin, or `background` for a model call outside a turn. */
  @PrimaryColumn({ type: 'varchar', length: 16, primaryKeyConstraintName: PK })
  origin!: string;

  @PrimaryColumn({ type: 'varchar', length: 16, primaryKeyConstraintName: PK })
  status!: string;

  /** The turn's closed reason; empty unless it failed. */
  @PrimaryColumn({ type: 'varchar', length: 16, default: '', primaryKeyConstraintName: PK })
  failure!: string;

  @PrimaryColumn({ type: 'varchar', length: 16, primaryKeyConstraintName: PK })
  provider!: string;

  @PrimaryColumn({ type: 'varchar', length: MODEL_ID_MAX, primaryKeyConstraintName: PK })
  model!: string;

  @Column({ type: 'integer', default: 0 })
  turns!: number;

  /** The turns' assistant messages in the chat, not the model's responses. */
  @Column({ type: 'integer', default: 0 })
  messages!: number;

  /** `bigint` comes back from the driver as a string. */
  @Column({ type: 'bigint', default: 0 })
  activeMs!: string;

  /** Fresh input: the turn's input less its cache reads and writes. */
  @Column({ type: 'bigint', default: 0 })
  inputTokens!: string;

  @Column({ type: 'bigint', default: 0 })
  outputTokens!: string;

  @Column({ type: 'bigint', default: 0 })
  cacheReadTokens!: string;

  @Column({ type: 'bigint', default: 0 })
  cacheWriteTokens!: string;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
