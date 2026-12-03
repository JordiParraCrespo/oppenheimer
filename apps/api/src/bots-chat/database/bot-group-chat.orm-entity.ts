import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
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

/** A group chat: the owner and several of their bots in one room (`1796307399798-AddBotGroupChats`). */
@Entity('bot_group_chat')
@Unique('UQ_bot_group_chat_organization_id', ['organizationId', 'id'])
@Index('IDX_bot_group_chat_recent', ['organizationId', 'createdByUserId', 'lastLineAt', 'id'])
@Index('IDX_bot_group_chat_created_by', ['createdByUserId'])
@Check('CHK_bot_group_chat_name', `char_length(btrim(name)) > 0`)
export class BotGroupChatOrmEntity {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_bot_group_chat' })
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: string;

  @Column({ type: 'varchar', length: 60 })
  name!: string;

  /** Who made it: the person its bots answer, as they answer their maker everywhere. */
  @Column({ type: 'uuid' })
  createdByUserId!: string;

  /** When its newest line was written; when it was made, before the first. */
  @Column({ type: TIMESTAMP_COLUMN_TYPE, default: () => 'now()' })
  lastLineAt!: Date;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
