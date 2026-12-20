import { TIMESTAMP_COLUMN_TYPE } from '@oppenheimer/backend-ddd';
import { Check, Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** A file an installed skill brought with it, as text. Replaced as a set, never edited. */
@Entity('bot_skill_file')
@Check('CHK_bot_skill_file_path', `"path" !~ '(^/|(^|/)\\.\\.(/|$))' AND "path" <> 'SKILL.md'`)
@Check('CHK_bot_skill_file_size', `"size" BETWEEN 0 AND 262144`)
export class BotSkillFileOrmEntity {
  @PrimaryColumn({ type: 'uuid' })
  organizationId!: string;

  @PrimaryColumn({ type: 'uuid' })
  skillId!: string;

  @PrimaryColumn({ type: 'varchar', length: 512 })
  path!: string;

  @Column({ type: 'text' })
  content!: string;

  @Column({ type: 'integer' })
  size!: number;

  @CreateDateColumn({ type: TIMESTAMP_COLUMN_TYPE })
  createdAt!: Date;
}
