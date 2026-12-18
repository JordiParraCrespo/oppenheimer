import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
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
@Check(
  'CHK_bot_usage_origin',
  `"origin" IN ('message', 'approval', 'question', 'routine', 'subscription', 'goal', 'loop', 'telegram', 'whatsapp', 'slack', 'github', 'check_back', 'background')`,
)
@Check('CHK_bot_usage_status', `"status" IN ('completed', 'cancelled', 'failed')`)
@Check(
  'CHK_bot_usage_failure',
  `("status" = 'failed') = ("failure" <> '') AND ("failure" = '' OR "failure" IN ('rate_limit', 'usage_limit', 'credential', 'refused', 'unavailable', 'context', 'time_limit', 'step_limit', 'stalled', 'loop', 'adrift', 'interrupted', 'storage', 'other'))`,
)
@Check(
  'CHK_bot_usage_provider',
  `"provider" IN ('anthropic', 'glm', 'openai', 'chatgpt', 'xai', 'gemini', 'deepseek')`,
)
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
  organizationId!: string;

  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: PK })
  botId!: string;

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

  @PrimaryColumn({ type: 'varchar', length: 128, primaryKeyConstraintName: PK })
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
