import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import { Check, Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/** A bot in a group chat, at its place in the order the room answers in. */
@Entity('bot_group_chat_member')
@Index('IDX_bot_group_chat_member_bot', ['organizationId', 'botId'])
@Index('IDX_bot_group_chat_member_room', ['organizationId', 'groupChatId', 'position'])
@Check('CHK_bot_group_chat_member_position', `position >= 0`)
export class BotGroupChatMemberOrmEntity {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_bot_group_chat_member' })
  groupChatId!: string;

  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_bot_group_chat_member' })
  botId!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'integer', default: 0 })
  position!: number;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;
}
