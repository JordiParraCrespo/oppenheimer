import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import type { BotId, HostId, OrganizationId } from '@oppenheimer/shared';
import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * The Claude Code conversation a chat continues on a host
 * (`1797178560472-AddBotHostConversation`): one per conversation and host.
 */
@Entity('bot_host_conversation')
@Index('IDX_bot_host_conversation_bot', ['organizationId', 'botId'])
@Index('IDX_bot_host_conversation_host', ['hostId'])
export class BotHostConversationOrmEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_bot_host_conversation' })
  organizationId!: OrganizationId;

  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_bot_host_conversation' })
  conversationId!: string;

  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_bot_host_conversation' })
  hostId!: HostId;

  @Column({ type: 'uuid' })
  botId!: BotId;

  @Column({ type: 'uuid' })
  claudeConversationId!: string;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
