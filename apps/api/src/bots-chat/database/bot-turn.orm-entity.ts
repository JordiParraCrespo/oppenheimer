import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { BotTurnFailure } from '@oppenheimer/shared';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { BOT_TURN_ERROR_MAX } from '../domain/turns/bot-turn.entity';

/** `"planLimits"` as stored: each window's share used and its reset, ISO 8601. */
export interface BotTurnPlanLimitsRecord {
  fiveHour: { usedPercent: number; resetsAt: string | null } | null;
  sevenDay: { usedPercent: number; resetsAt: string | null } | null;
}

/**
 * One message of yours and the bot's answer (`1791001800000-AddBotTurns`), or
 * one another bot sent it (`1791002600000-AddBotPeerMessages`).
 */
@Entity('bot_turn')
@Unique('UQ_bot_turn_organization_id', ['organizationId', 'id'])
@Index('IDX_bot_turn_bot', ['organizationId', 'botId', 'createdAt', 'id'])
@Index('IDX_bot_turn_conversation', ['organizationId', 'conversationId'])
@Index('IDX_bot_turn_ended', ['organizationId', 'botId', 'endedAt'], {
  where: '"endedAt" IS NOT NULL',
})
@Index('IDX_bot_turn_active', ['organizationId', 'botId', 'createdAt'], {
  where: `"status" IN ('queued', 'running')`,
})
@Index('UQ_bot_turn_running', ['botId'], { unique: true, where: `"status" = 'running'` })
@Index('UQ_bot_turn_source', ['botId', 'sourceKey'], {
  unique: true,
  where: '"sourceKey" IS NOT NULL',
})
@Index('IDX_bot_turn_requested_by', ['requestedByUserId'], {
  where: '"requestedByUserId" IS NOT NULL',
})
@Check(
  'CHK_bot_turn_status',
  `"status" IN ('queued', 'running', 'completed', 'cancelled', 'failed')`,
)
@Check(
  'CHK_bot_turn_provider',
  `"provider" IN ('anthropic', 'glm', 'openai', 'chatgpt', 'xai', 'gemini', 'deepseek')`,
)
@Check(
  'CHK_bot_turn_origin',
  `"origin" IN ('message', 'approval', 'question', 'routine', 'subscription', 'goal', 'loop', 'telegram', 'whatsapp', 'slack', 'github', 'check_back')`,
)
@Check(
  'CHK_bot_turn_failure',
  `"failure" IS NULL OR "failure" IN ('rate_limit', 'usage_limit', 'credential', 'refused', 'unavailable', 'context', 'time_limit', 'step_limit', 'stalled', 'loop', 'adrift', 'interrupted', 'storage', 'other')`,
)
@Check('CHK_bot_turn_tokens', `"inputTokens" >= 0 AND "outputTokens" >= 0`)
@Check('CHK_bot_turn_cache_tokens', `"cacheReadTokens" >= 0 AND "cacheWriteTokens" >= 0`)
@Check(
  'CHK_bot_turn_context',
  `("contextTokens" IS NULL OR "contextTokens" >= 0) AND ("contextWindow" IS NULL OR "contextWindow" > 0)`,
)
@Check('CHK_bot_turn_lane', `"lane" IN ('owner', 'bots', 'background')`)
@Check('CHK_bot_turn_chain_depth', `"chainDepth" >= 0`)
@Index('IDX_bot_turn_chain', ['organizationId', 'chainId'], { where: '"chainId" IS NOT NULL' })
@Index('UQ_bot_turn_held_for', ['organizationId', 'heldForTurnId'], {
  unique: true,
  where: '"heldForTurnId" IS NOT NULL',
})
@Index('UQ_bot_turn_answers', ['organizationId', 'answersTurnId'], {
  unique: true,
  where: '"answersTurnId" IS NOT NULL',
})
@Index('IDX_bot_turn_asked_by_bot', ['organizationId', 'askedByBotId'], {
  where: '"askedByBotId" IS NOT NULL',
})
@Index('IDX_bot_turn_asked_by_turn', ['organizationId', 'askedByTurnId'], {
  where: '"askedByTurnId" IS NOT NULL',
})
export class BotTurnOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'uuid' })
  botId!: string;

  /** Its conversation (`1794241820830-AnswerOnTelegram`): the bot's id for its console chat. */
  @Column({ type: 'uuid' })
  conversationId!: string;

  @Column({ type: 'uuid', nullable: true })
  requestedByUserId!: string | null;

  @Column({ type: 'varchar', length: 16, default: 'queued' })
  status!: string;

  /** Why it exists: a message, an approval's decision, a routine's run, or a subscription's wake. */
  @Column({ type: 'varchar', length: 16, default: 'message' })
  origin!: string;

  /** What makes it happen once (`automation-run:<runId>`); null for a message. */
  @Column({ type: 'varchar', length: 128, nullable: true })
  sourceKey!: string | null;

  @Column({ type: 'varchar', length: 16 })
  provider!: string;

  @Column({ type: 'varchar', length: 128 })
  model!: string;

  @Column({ type: 'varchar', length: 16, nullable: true })
  effort!: string | null;

  /** The sender's IANA time zone; null means UTC. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  timeZone!: string | null;

  /** The sending credential's scopes; null for a browser session. A retired one is dropped when it is read. */
  @Column({ type: 'jsonb', nullable: true })
  credentialScopes!: string[] | null;

  @Column({ type: 'varchar', length: BOT_TURN_ERROR_MAX, nullable: true })
  error!: string | null;

  /** What kind of failure `error` is (`BOT_TURN_FAILURES`); null unless the turn failed. */
  @Column({ type: 'varchar', length: 16, nullable: true })
  failure!: BotTurnFailure | null;

  @Column({ type: 'integer', default: 0 })
  inputTokens!: number;

  @Column({ type: 'integer', default: 0 })
  outputTokens!: number;

  /** How much of `inputTokens` was read from the provider's prompt cache. */
  @Column({ type: 'integer', default: 0 })
  cacheReadTokens!: number;

  /** How much of `inputTokens` was written to it. */
  @Column({ type: 'integer', default: 0 })
  cacheWriteTokens!: number;

  /** What the last model call was sent; null before an answer. */
  @Column({ type: 'integer', nullable: true })
  contextTokens!: number | null;

  /** The model's window, when the engine said it. */
  @Column({ type: 'integer', nullable: true })
  contextWindow!: number | null;

  /** A subscription's usage windows as the last answer said them; read whole. */
  @Column({ type: 'jsonb', nullable: true })
  planLimits!: BotTurnPlanLimitsRecord | null;

  /** Which of the bot's waiting turns runs first (`BotTurnLane`). */
  @Column({ type: 'varchar', length: 16, default: 'owner' })
  lane!: string;

  /** The first turn of the chain this one belongs to; null on an owner turn. No FK: a correlation id. */
  @Column({ type: 'uuid', nullable: true })
  chainId!: string | null;

  @Column({ type: 'smallint', default: 0 })
  chainDepth!: number;

  /** The bot whose call queued this turn; null on yours, or once that bot is deleted. */
  @Column({ type: 'uuid', nullable: true })
  askedByBotId!: string | null;

  @Column({ type: 'uuid', nullable: true })
  askedByTurnId!: string | null;

  /** Sent with `ask_bot`: the answer goes back to the asker when this turn ends. */
  @Column({ type: 'boolean', default: false })
  replyRequested!: boolean;

  /**
   * Sent as a steer (`1791005730000-AddBotTurnSteer`): while queued, the
   * running turn of its sender takes its message at its next tool call.
   */
  @Column({ type: 'boolean', default: false })
  steer!: boolean;

  /**
   * A contact's turn (`1795172296524-AddBotTurnContact`): run for someone who
   * is not the owner, without the owner's tools or memory; `direct` or
   * `group`, null for any other turn.
   */
  @Column({ type: 'varchar', length: 8, nullable: true })
  contact!: string | null;

  /** On an answer's turn: the turn it answers. */
  @Column({ type: 'uuid', nullable: true })
  answersTurnId!: string | null;

  /**
   * On an owner's channel turn whose answer is held back: the turn the
   * person's next message opened. Written by `finish` alone.
   */
  @Column({ type: 'uuid', nullable: true })
  heldForTurnId!: string | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  cancelRequestedAt!: Date | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  startedAt!: Date | null;

  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  endedAt!: Date | null;

  /** When this turn's tokens were added to its goal; null until then, and for a turn of no goal. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, nullable: true })
  goalSpendCountedAt!: Date | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
