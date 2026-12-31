import { sqlList, TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import {
  BOT_TOOL_DECISIONS,
  type BotId,
  type OrganizationId,
  type UserId,
} from '@oppenheimer/shared';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * The owner's setting for one tool of a bot (`1791004700000-AddBotPermissions`):
 * the tool's decision, or a standing grant on one thing (with a subject).
 */
@Entity('bot_tool_permission')
// NULLS NOT DISTINCT, which TypeORM cannot express: the migration's.
@Index('UQ_bot_tool_permission', { synchronize: false })
@Index('IDX_bot_tool_permission_bot', ['organizationId', 'botId'])
@Index('IDX_bot_tool_permission_created_by', ['createdByUserId'], {
  where: `"createdByUserId" IS NOT NULL`,
})
@Check('CHK_bot_tool_permission_decision', `"decision" IN (${sqlList(BOT_TOOL_DECISIONS)})`)
@Check('CHK_bot_tool_permission_tool', `char_length("tool") > 0`)
@Check(
  'CHK_bot_tool_permission_subject',
  `num_nonnulls("subjectKind", "subjectKey", "subjectLabel") IN (0, 3)`,
)
@Check('CHK_bot_tool_permission_grant', `"subjectKind" IS NULL OR "decision" = 'allow'`)
export class BotToolPermissionOrmEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  organizationId!: OrganizationId;

  @Column({ type: 'uuid' })
  botId!: BotId;

  @Column({ type: 'varchar', length: 64 })
  tool!: string;

  @Column({ type: 'varchar', length: 8 })
  decision!: string;

  @Column({ type: 'varchar', length: 32, nullable: true })
  subjectKind!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  subjectKey!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  subjectLabel!: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdByUserId!: UserId | null;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;

  @UpdateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  updatedAt!: Date;
}
